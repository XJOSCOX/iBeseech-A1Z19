BEGIN;

-- Derive a private Home label from the saved approximate area only.
-- Use the same city ambiguity rule and search radius as Current evidence.
CREATE FUNCTION ibeseech.location_home_area_label(
  catalog text, market text, anchor extensions.geography, uncertainty double precision
) RETURNS text LANGUAGE sql STABLE STRICT SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE WHEN nearest.next_metres IS NULL OR nearest.next_metres-nearest.metres>2*greatest(3200,uncertainty)
    THEN nearest.label END
  FROM (
    SELECT c.label,c.geoname_id,extensions.st_distance(c.center,anchor) AS metres,
      lead(extensions.st_distance(c.center,anchor)) OVER (
        ORDER BY extensions.st_distance(c.center,anchor),c.geoname_id
      ) AS next_metres
    FROM ibeseech.location_city_reference c
    JOIN ibeseech.location_market_reference b USING (version,market_code)
    WHERE c.version=catalog AND c.market_code=market AND extensions.st_dwithin(c.center,anchor,50000)
      AND extensions.st_covers(b.boundary,c.center::extensions.geometry)
      AND market=ibeseech.location_coarse_market(catalog,anchor,greatest(3200,uncertainty))
  ) nearest
  ORDER BY nearest.metres,nearest.geoname_id LIMIT 1
$$;

REVOKE ALL ON FUNCTION ibeseech.location_home_area_label(text,text,extensions.geography,double precision)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

CREATE OR REPLACE FUNCTION ibeseech.location_snapshot(profile uuid, catalog text, env text, base jsonb)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT jsonb_build_object(
    'policy',cfg.settings || jsonb_build_object('revision',cfg.revision,
      'foregroundMinutes',(cfg.settings->>'recentEvidenceMinutes')::integer/2),
    'current',ibeseech.location_evidence_view(profile,catalog,env,statement_timestamp())-'code'-'observedAt',
    'home',CASE WHEN s.home_point IS NOT NULL THEN jsonb_build_object(
      'area',coalesce(city.label,
        ibeseech.location_home_area_label(s.home_version,s.home_market,s.home_point,s.home_uncertainty_metres),
        s.home_market),'regionCode',s.home_market,'confirmedAt',s.home_confirmed_at) END,
    'homeDeferred',coalesce(s.home_deferred,false),
    'dating',jsonb_build_object('mode',coalesce(s.dating_mode,cfg.settings->>'defaultMode'),
      'explicitMode',s.dating_mode IS NOT NULL,'kind',o.kind,'area',o.label,'regionCode',o.market,
      'reason',o.reason,'savedRemoteSlot',s.remote_slot),
    'trip',CASE WHEN s.trip_open AND s.trip_detection_epoch=cfg.travel_epoch AND
      (cfg.settings->>'travelDetection')::boolean AND o.fresh THEN jsonb_build_object(
        'choice',s.trip_choice,'actions',jsonb_build_array('current','home','relocate')) END,
    'radius',jsonb_build_object('miles',ibeseech.discovery_radius_miles(profile),
      'explicit',coalesce((SELECT dp.answers ? 'radius' FROM ibeseech.dating_preferences dp WHERE dp.profile_id=profile),false),
      'unit',coalesce(base->'preferences'->>'unit','mi'),'policy',base->'policy','revision',base->'revision'),
    'remoteSlots',coalesce((SELECT (ibeseech.discovery_effective_policy(ibeseech.discovery_policy_current())
      #>> ARRAY['location','maxSelected',ibeseech.discovery_tier(p.account_id,env)])::integer
      FROM ibeseech.member_profiles p WHERE p.id=profile),0),
    'revisions',jsonb_build_object('current',coalesce(s.current_revision,0),
      'choice',coalesce(s.choice_revision,0),'trip',coalesce(s.trip_revision,0)))
  FROM ibeseech.location_policy(env) cfg
  LEFT JOIN ibeseech.member_location_state s ON s.profile_id=profile
  LEFT JOIN ibeseech.location_city_reference city ON (city.version,city.geoname_id)=(s.home_version,s.home_city_id)
  LEFT JOIN LATERAL ibeseech.location_origin(profile,env,NULL) o ON true
$$;

COMMIT;
