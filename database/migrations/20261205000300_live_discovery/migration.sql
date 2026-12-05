BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Live Discovery requires the dedicated migrator' USING ERRCODE='42501'; END IF;
END
$owner$;

-- Store the opted-in socket fence, not a client-provided member or geographic scope.
ALTER TABLE ibeseech.rt_connection ADD COLUMN discovery_generation uuid,
  ADD COLUMN discovery_slot integer CHECK (discovery_slot BETWEEN 1 AND 10),
  ADD COLUMN discovery_scope_generation uuid;

CREATE TABLE ibeseech.rt_discovery_change (
  environment text NOT NULL CHECK (environment IN ('local','development')),
  subject uuid NOT NULL,
  token uuid NOT NULL,
  due_at timestamptz NOT NULL,
  before_location bytea,
  location_only boolean NOT NULL,
  cross_viewer boolean NOT NULL,
  slot integer NOT NULL CHECK (slot BETWEEN 0 AND 128),
  PRIMARY KEY (environment,subject),
  UNIQUE (environment,slot),
  CHECK ((slot=0)=(subject='00000000-0000-0000-0000-000000000000'::uuid))
);
CREATE INDEX rt_discovery_due ON ibeseech.rt_discovery_change(environment,due_at);
CREATE INDEX rt_entitlement_deadline ON ibeseech.discovery_entitlement_evidence(environment,expires_at)
  WHERE revoked_at IS NULL;
CREATE INDEX rt_assurance_deadline ON ibeseech.discovery_verification_evidence(environment,expires_at);
CREATE INDEX rt_restriction_deadline ON ibeseech.account_restrictions(ends_at) WHERE ends_at IS NOT NULL;
CREATE TABLE ibeseech.rt_discovery_clock (
  environment text PRIMARY KEY CHECK (environment IN ('local','development')),
  scanned_at timestamptz NOT NULL
);

ALTER TABLE ibeseech.rt_discovery_change ENABLE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.rt_discovery_change FORCE ROW LEVEL SECURITY;
CREATE POLICY rt_discovery_owner ON ibeseech.rt_discovery_change TO ibeseech_migrator USING (true) WITH CHECK (true);
ALTER TABLE ibeseech.rt_discovery_clock ENABLE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.rt_discovery_clock FORCE ROW LEVEL SECURITY;
CREATE POLICY rt_discovery_owner ON ibeseech.rt_discovery_clock TO ibeseech_migrator USING (true) WITH CHECK (true);
REVOKE ALL ON ibeseech.rt_discovery_change,ibeseech.rt_discovery_clock FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

-- Comparison stays in protected SQL. Coarse/precision mode and published
-- distance eligibility can matter even when a representative point is unchanged.
CREATE FUNCTION ibeseech.rt_discovery_location_key(profile uuid, env text) RETURNS bytea
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT sha256(convert_to(jsonb_build_array(
    encode(ibeseech.location_dating_transition_key(profile,env),'hex'),
    CASE WHEN o.kind='current' THEN o.fresh END,
    CASE WHEN o.kind='current' AND o.fresh THEN l.accuracy_metres END
  )::text,'UTF8'))
  FROM ibeseech.location_origin(profile,env,NULL) o
  LEFT JOIN ibeseech.location_resolution_input l ON l.profile_id=profile
$$;

CREATE FUNCTION ibeseech.rt_discovery_note(
  env text, aid uuid, related boolean, only_location boolean DEFAULT false, former bytea DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  n timestamptz:=clock_timestamp();
  global_subject constant uuid:='00000000-0000-0000-0000-000000000000';
  free_slot integer;
BEGIN
  IF env NOT IN ('local','development') OR NOT EXISTS (
    SELECT FROM ibeseech.rt_connection c WHERE c.environment=env
      AND c.generation IS NOT NULL AND c.lease_until>n
  ) THEN RETURN; END IF;
  IF aid IS NOT NULL AND aid<>global_subject THEN
    FOR attempt IN 1..4 LOOP
      UPDATE ibeseech.rt_discovery_change c
        SET token=gen_random_uuid(),location_only=c.location_only AND only_location,
          cross_viewer=c.cross_viewer OR related
        WHERE c.environment=env AND c.subject=aid;
      IF FOUND THEN RETURN; END IF;

      -- The unique slot, rather than an unlocked count, enforces the cap
      -- across concurrent writers. Spread simultaneous admissions across slots.
      SELECT available INTO free_slot FROM generate_series(1,128) available
      WHERE NOT EXISTS (SELECT FROM ibeseech.rt_discovery_change c
        WHERE c.environment=env AND c.slot=available)
      ORDER BY (available+get_byte(uuid_send(aid),0)+29*(attempt-1))%128 LIMIT 1;
      IF free_slot IS NULL THEN EXIT; END IF;
      IF NOT pg_try_advisory_xact_lock(CASE WHEN env='local' THEN 30600 ELSE 30601 END,free_slot)
        THEN CONTINUE; END IF;

      INSERT INTO ibeseech.rt_discovery_change
        (environment,subject,token,due_at,before_location,location_only,cross_viewer,slot)
      VALUES(env,aid,gen_random_uuid(),n+interval '250 milliseconds',former,only_location,related,free_slot)
      ON CONFLICT DO NOTHING;
      IF FOUND THEN RETURN; END IF;
    END LOOP;
  END IF;
  INSERT INTO ibeseech.rt_discovery_change AS c
    (environment,subject,token,due_at,before_location,location_only,cross_viewer,slot)
  VALUES(env,global_subject,gen_random_uuid(),n+interval '250 milliseconds',NULL,false,true,0)
  ON CONFLICT (environment,subject) DO UPDATE SET token=excluded.token;
END
$$;

CREATE FUNCTION ibeseech.rt_discovery_capture() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  prior jsonb:='{}';
  next jsonb:='{}';
  row_form jsonb;
  env text;
  aid uuid;
  profile uuid;
  passthrough record;
BEGIN
  IF TG_OP='DELETE' THEN passthrough:=OLD; ELSE passthrough:=NEW; END IF;
  -- Keep changes between connection admission, subscribe and the first scan.
  IF NOT EXISTS (SELECT FROM ibeseech.rt_connection c
    WHERE c.generation IS NOT NULL AND c.lease_until>clock_timestamp()) THEN RETURN passthrough; END IF;
  IF TG_OP<>'INSERT' THEN prior:=to_jsonb(OLD); END IF;
  IF TG_OP<>'DELETE' THEN next:=to_jsonb(NEW); END IF;
  IF TG_OP='UPDATE' AND prior=next THEN RETURN passthrough; END IF;
  row_form:=CASE WHEN TG_OP='DELETE' THEN prior ELSE next END;
  SELECT p.environment INTO env FROM ibeseech.admission_policy p WHERE p.id;
  IF env IS NULL OR env NOT IN ('local','development') THEN RETURN passthrough; END IF;
  IF row_form ? 'environment' AND row_form->>'environment' IS DISTINCT FROM env THEN RETURN passthrough; END IF;

  IF TG_ARGV[0]='policy' THEN
    PERFORM ibeseech.rt_discovery_note(env,NULL,true);
  ELSIF TG_ARGV[0]='precision_session' THEN
    IF EXISTS (SELECT FROM ibeseech.device_dating_location l
      WHERE l.evidence_session=(row_form->>'id')::uuid AND l.precise_point IS NOT NULL) THEN
      PERFORM ibeseech.rt_discovery_note(env,(row_form->>'account_id')::uuid,true);
    END IF;
  ELSIF TG_ARGV[0]='block' THEN
    PERFORM ibeseech.rt_discovery_note(env,(row_form->>'blocker_id')::uuid,false);
    PERFORM ibeseech.rt_discovery_note(env,(row_form->>'blocked_id')::uuid,false);
  ELSE
    IF TG_ARGV[0]='account_id' THEN aid:=(row_form->>'account_id')::uuid;
    ELSIF TG_ARGV[0]='account' THEN aid:=(row_form->>'id')::uuid;
    ELSE
      profile:=(row_form->>'profile_id')::uuid;
      SELECT p.account_id INTO aid FROM ibeseech.member_profiles p WHERE p.id=profile;
    END IF;
    IF aid IS NULL OR NOT ibeseech.verification_account_in_environment(env,aid) THEN RETURN passthrough; END IF;
    IF TG_ARGV[0]='location' THEN
      PERFORM ibeseech.rt_discovery_note(env,aid,true,true,ibeseech.rt_discovery_location_key(profile,env));
    ELSE
      PERFORM ibeseech.rt_discovery_note(env,aid,true);
    END IF;
  END IF;
  RETURN passthrough;
END
$$;

-- Before-commit capture rolls back with every domain transaction. Location
-- sources compare the first pre-write effective origin with the committed one.
CREATE TRIGGER rt_discovery_account BEFORE UPDATE OF lifecycle,onboarding_completed_at OR DELETE ON ibeseech.accounts
  FOR EACH ROW EXECUTE FUNCTION ibeseech.rt_discovery_capture('account');
CREATE TRIGGER rt_discovery_precision_session AFTER UPDATE OF state,revoked_at ON ibeseech.account_sessions
  FOR EACH ROW WHEN (OLD.state IS DISTINCT FROM NEW.state OR OLD.revoked_at IS DISTINCT FROM NEW.revoked_at)
  EXECUTE FUNCTION ibeseech.rt_discovery_capture('precision_session');
CREATE TRIGGER rt_discovery_restriction AFTER INSERT OR UPDATE OR DELETE ON ibeseech.account_restrictions
  FOR EACH ROW EXECUTE FUNCTION ibeseech.rt_discovery_capture('account_id');
CREATE TRIGGER rt_discovery_profile BEFORE DELETE ON ibeseech.member_profiles
  FOR EACH ROW EXECUTE FUNCTION ibeseech.rt_discovery_capture('account_id');
CREATE TRIGGER rt_discovery_answers AFTER UPDATE OF answers OR DELETE ON ibeseech.onboarding_drafts
  FOR EACH ROW EXECUTE FUNCTION ibeseech.rt_discovery_capture('profile');
CREATE TRIGGER rt_discovery_preferences AFTER INSERT OR UPDATE OF answers OR DELETE ON ibeseech.dating_preferences
  FOR EACH ROW EXECUTE FUNCTION ibeseech.rt_discovery_capture('profile');
CREATE TRIGGER rt_discovery_privacy AFTER INSERT OR UPDATE OF mode,paused,verified_only,shown,results_identity_only OR DELETE ON ibeseech.member_profile_privacy
  FOR EACH ROW EXECUTE FUNCTION ibeseech.rt_discovery_capture('profile');
CREATE TRIGGER rt_discovery_media_added AFTER INSERT ON ibeseech.profile_media
  FOR EACH ROW WHEN (NEW.state='review') EXECUTE FUNCTION ibeseech.rt_discovery_capture('profile');
CREATE TRIGGER rt_discovery_media_changed AFTER UPDATE OF state,position,attempt_id ON ibeseech.profile_media
  FOR EACH ROW WHEN (NEW.state='review' OR OLD.state='review') EXECUTE FUNCTION ibeseech.rt_discovery_capture('profile');
CREATE TRIGGER rt_discovery_media_removed AFTER DELETE ON ibeseech.profile_media
  FOR EACH ROW WHEN (OLD.state='review') EXECUTE FUNCTION ibeseech.rt_discovery_capture('profile');
CREATE TRIGGER rt_discovery_block AFTER INSERT OR DELETE ON ibeseech.discovery_blocks
  FOR EACH ROW EXECUTE FUNCTION ibeseech.rt_discovery_capture('block');
CREATE TRIGGER rt_discovery_verification AFTER INSERT OR UPDATE OR DELETE ON ibeseech.discovery_verification_evidence
  FOR EACH ROW EXECUTE FUNCTION ibeseech.rt_discovery_capture('account_id');
CREATE TRIGGER rt_discovery_entitlement AFTER INSERT OR UPDATE OR DELETE ON ibeseech.discovery_entitlement_evidence
  FOR EACH ROW EXECUTE FUNCTION ibeseech.rt_discovery_capture('account_id');
CREATE TRIGGER rt_discovery_evidence BEFORE INSERT OR UPDATE OF observed_at,precise_point OR DELETE ON ibeseech.device_dating_location
  FOR EACH ROW EXECUTE FUNCTION ibeseech.rt_discovery_capture('location');
CREATE TRIGGER rt_discovery_current BEFORE INSERT OR UPDATE OF coarse_cell,market,version OR DELETE ON ibeseech.member_accepted_current
  FOR EACH ROW EXECUTE FUNCTION ibeseech.rt_discovery_capture('location');
CREATE TRIGGER rt_discovery_dating BEFORE INSERT OR UPDATE OF home_point,home_market,dating_mode,remote_slot,
  remote_version,remote_city_id,trip_open,trip_choice,trip_detection_epoch OR DELETE ON ibeseech.member_location_state
  FOR EACH ROW EXECUTE FUNCTION ibeseech.rt_discovery_capture('location');
CREATE TRIGGER rt_discovery_remote AFTER INSERT OR UPDATE OR DELETE ON ibeseech.discovery_selected_locations
  FOR EACH ROW EXECUTE FUNCTION ibeseech.rt_discovery_capture('profile');
CREATE TRIGGER rt_discovery_market AFTER INSERT OR UPDATE OR DELETE ON ibeseech.discovery_active_markets
  FOR EACH ROW EXECUTE FUNCTION ibeseech.rt_discovery_capture('policy');
CREATE TRIGGER rt_discovery_policy AFTER UPDATE OF revision ON ibeseech.discovery_policy_head
  FOR EACH ROW EXECUTE FUNCTION ibeseech.rt_discovery_capture('policy');
CREATE TRIGGER rt_discovery_onboarding_policy AFTER UPDATE OF revision ON ibeseech.onboarding_configuration_head
  FOR EACH ROW EXECUTE FUNCTION ibeseech.rt_discovery_capture('policy');
CREATE TRIGGER rt_discovery_location_policy AFTER INSERT ON ibeseech.location_policy_versions
  FOR EACH ROW EXECUTE FUNCTION ibeseech.rt_discovery_capture('policy');
CREATE TRIGGER rt_discovery_assurance_policy AFTER INSERT OR UPDATE OR DELETE ON ibeseech.verification_policy_versions
  FOR EACH ROW EXECUTE FUNCTION ibeseech.rt_discovery_capture('policy');
CREATE TRIGGER rt_discovery_issuer AFTER INSERT OR UPDATE OF active OR DELETE ON ibeseech.verification_trusted_issuers
  FOR EACH ROW EXECUTE FUNCTION ibeseech.rt_discovery_capture('policy');

-- This protected projection is intentionally a necessary base match only.
-- Transient search filters remain private to the existing authorized REST read.
CREATE FUNCTION ibeseech.rt_discovery_pairs(env text, scopes jsonb, subjects uuid[])
RETURNS TABLE(subject uuid, viewer uuid)
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  WITH viewing AS MATERIALIZED (
    SELECT DISTINCT v.aid,v.slot FROM jsonb_to_recordset(scopes) v(aid uuid,slot integer)
  ), policy AS MATERIALIZED (
    SELECT ibeseech.discovery_effective_policy(ibeseech.discovery_policy_current())->>'status'='enabled' AS enabled
  ), facts AS MATERIALIZED (
    SELECT p.account_id AS aid,p.id AS profile,
      d.answers->>'sex' AS sex,d.answers->>'datingPreference' AS preference,
      CASE WHEN EXISTS (SELECT FROM viewing v WHERE v.aid=p.account_id)
        THEN ibeseech.discovery_profile_answers(d.answers,
          ibeseech.onboarding_configuration_fields(ibeseech.onboarding_configuration_effective(p.account_id))) END AS viewer_answers,
      ibeseech.discovery_csv(d.answers->>'relationshipIntentions') AS intentions,
      coalesce(pref.answers #>> '{modes,relationshipIntentions}','flexible')='required' AS required,
      coalesce(priv.shown,ibeseech.discovery_default_shown()) @> ARRAY['city'] AS city_visible,
      coalesce(priv.verified_only,false) AS verified_only,
      coalesce(priv.results_identity_only,false) AS identity_only,
      ibeseech.discovery_radius_miles(p.id) AS radius,
      ibeseech.verification_genuine_level(env,p.account_id,statement_timestamp()) AS level
    FROM ibeseech.member_profiles p
    JOIN ibeseech.onboarding_drafts d ON d.profile_id=p.id
    LEFT JOIN ibeseech.member_profile_privacy priv ON priv.profile_id=p.id
    LEFT JOIN ibeseech.dating_preferences pref ON pref.profile_id=p.id
    CROSS JOIN policy
    WHERE policy.enabled AND cardinality(subjects)>0 AND (p.account_id=ANY(subjects) OR EXISTS (SELECT FROM viewing v WHERE v.aid=p.account_id))
      AND ibeseech.discovery_member_eligible(p.account_id,env)
  ), members AS MATERIALIZED (
    SELECT f.*,f.level=0 AND ibeseech.verification_development_evidence(env,f.aid) AS test
    FROM facts f
  ), origin_keys AS (
    SELECT v.aid,v.slot FROM viewing v
    UNION SELECT unnest(subjects),NULL::integer
  ), origins AS MATERIALIZED (
    SELECT k.aid,k.slot,o.point,o.kind
    FROM origin_keys k JOIN members m ON m.aid=k.aid
    CROSS JOIN LATERAL ibeseech.location_origin(m.profile,env,k.slot) o
  )
  SELECT DISTINCT b.aid,a.aid FROM viewing v
  JOIN members a ON a.aid=v.aid
  JOIN origins ao ON ao.aid=a.aid AND ao.slot IS NOT DISTINCT FROM v.slot
  JOIN members b ON b.aid=ANY(subjects) AND b.aid<>a.aid
  JOIN origins bo ON bo.aid=b.aid AND bo.slot IS NULL
  WHERE a.radius IS NOT NULL AND b.radius IS NOT NULL
    AND extensions.st_dwithin(ao.point,bo.point,least(a.radius,b.radius)*1609.344)
    AND ((ao.kind<>'remote' AND bo.kind<>'remote') OR (a.city_visible AND b.city_visible))
    AND NOT EXISTS (SELECT FROM ibeseech.discovery_blocks k
      WHERE (k.blocker_id,k.blocked_id) IN ((a.aid,b.aid),(b.aid,a.aid)))
    AND ibeseech.discovery_preference_accepts(a.viewer_answers->>'datingPreference',b.sex)
    AND ibeseech.discovery_preference_accepts(b.preference,a.sex)
    AND ((NOT a.required AND NOT b.required) OR ibeseech.discovery_csv(a.viewer_answers->>'relationshipIntentions') && b.intentions)
    AND a.test=b.test AND (NOT a.identity_only OR b.level=2)
    AND ibeseech.discovery_verification_pair(CASE WHEN a.test THEN 1 ELSE a.level END,
      CASE WHEN b.test THEN 1 ELSE b.level END,b.verified_only)
$$;

CREATE FUNCTION ibeseech.rt_discovery_deadlines(env text, n timestamptz) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE since timestamptz; aid uuid; work uuid[]; recency integer;
BEGIN
  SELECT c.scanned_at INTO since FROM ibeseech.rt_discovery_clock c WHERE c.environment=env;
  IF since IS NOT NULL AND since>n-interval '1 second' THEN RETURN; END IF;
  INSERT INTO ibeseech.rt_discovery_clock VALUES(env,n)
    ON CONFLICT(environment) DO UPDATE SET scanned_at=excluded.scanned_at;
  -- A long scan gap cannot prove that connected views saw scheduled changes.
  IF since<n-interval '60 seconds' THEN
    PERFORM ibeseech.rt_discovery_note(env,NULL,true);
    RETURN;
  END IF;
  since:=coalesce(since,n-interval '2 seconds');
  SELECT (settings->>'recentEvidenceMinutes')::integer INTO recency FROM ibeseech.location_policy(env);
  SELECT array_agg(member_id) INTO work FROM (
    SELECT member_id FROM (
      SELECT account_id AS member_id FROM ibeseech.discovery_entitlement_evidence
        WHERE environment=env AND revoked_at IS NULL AND
          ((expires_at>since AND expires_at<=n) OR (issued_at>since AND issued_at<=n))
      UNION
      SELECT account_id FROM ibeseech.discovery_verification_evidence WHERE environment=env AND
        ((expires_at>since AND expires_at<=n) OR (issued_at>since AND issued_at<=n))
      UNION
      SELECT account_id FROM ibeseech.account_restrictions
        WHERE (ends_at>since AND ends_at<=n) OR (starts_at>since AND starts_at<=n)
      UNION
      SELECT p.account_id FROM ibeseech.device_dating_location l
        JOIN ibeseech.member_profiles p ON p.id=l.profile_id
        LEFT JOIN ibeseech.account_sessions s ON s.id=l.evidence_session
        WHERE (l.observed_at>since-make_interval(mins=>recency) AND l.observed_at<=n-make_interval(mins=>recency))
          OR (l.precise_point IS NOT NULL AND least(l.expires_at,s.idle_deadline,s.absolute_deadline)>since
            AND least(l.expires_at,s.idle_deadline,s.absolute_deadline)<=n)
    ) affected LIMIT 25
  ) batch;
  IF cardinality(work)>24 THEN PERFORM ibeseech.rt_discovery_note(env,NULL,true); RETURN; END IF;
  FOREACH aid IN ARRAY coalesce(work,ARRAY[]::uuid[]) LOOP
    PERFORM ibeseech.rt_discovery_note(env,aid,true);
  END LOOP;
END
$$;

CREATE FUNCTION ibeseech.rt_discovery_dispatch(env text) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  n timestamptz:=clock_timestamp();
  scopes jsonb;
  audience_size integer;
  viewer uuid;
  job record;
  notified uuid[]:=ARRAY[]::uuid[];
  delivered boolean;
  global_subject constant uuid:='00000000-0000-0000-0000-000000000000';
BEGIN
  IF NOT EXISTS (SELECT FROM ibeseech.rt_connection c WHERE c.environment=env
      AND c.discovery_generation=c.generation AND c.lease_until>n) THEN RETURN; END IF;
  IF NOT pg_try_advisory_xact_lock(30574,CASE WHEN env='local' THEN 1 ELSE 2 END) THEN RETURN; END IF;
  -- Failed dirty admission due to busy work leaves the private job pending.
  IF NOT pg_try_advisory_xact_lock(30573,CASE WHEN env='local' THEN 1 ELSE 2 END) THEN RETURN; END IF;
  PERFORM ibeseech.rt_discovery_deadlines(env,n);
  IF NOT EXISTS (SELECT FROM ibeseech.rt_discovery_change c WHERE c.environment=env AND c.due_at<=n) THEN RETURN; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('aid',a.account_id,'slot',a.discovery_slot)),'[]'),count(*)
  INTO scopes,audience_size FROM (
    SELECT DISTINCT s.account_id,
      CASE WHEN c.discovery_scope_generation=c.generation THEN c.discovery_slot END AS discovery_slot
    FROM ibeseech.rt_connection c
    JOIN ibeseech.account_sessions s ON s.id=c.session_id
    WHERE c.environment=env AND c.discovery_generation=c.generation AND c.lease_until>n
      AND ibeseech.rt_actor(s.id,s.account_id,s.access_digest,env)>n LIMIT 25
  ) a;
  IF audience_size>24 THEN
    -- Bounded authorized recovery for saturation only, with no subject payload.
    INSERT INTO ibeseech.rt_dirty_overflow VALUES(env,gen_random_uuid(),n+interval '60 seconds')
    ON CONFLICT(environment) DO UPDATE SET epoch=excluded.epoch,expires_at=excluded.expires_at
      WHERE rt_dirty_overflow.expires_at<=n+interval '55 seconds';
    IF NOT FOUND THEN RETURN; END IF;
    DELETE FROM ibeseech.rt_discovery_change c WHERE (c.environment,c.subject) IN (
      SELECT j.environment,j.subject FROM ibeseech.rt_discovery_change j
      WHERE j.environment=env AND j.due_at<=n ORDER BY (j.slot=0) DESC,j.due_at,j.subject LIMIT 4);
    RETURN;
  END IF;
  FOR job IN
    WITH due AS MATERIALIZED (
      SELECT c.* FROM ibeseech.rt_discovery_change c
      WHERE c.environment=env AND c.due_at<=n ORDER BY (c.slot=0) DESC,c.due_at,c.subject LIMIT 4
    ), changed AS MATERIALIZED (
      SELECT d.* FROM due d LEFT JOIN ibeseech.member_profiles p ON p.account_id=d.subject
      WHERE NOT d.location_only
        OR d.before_location IS DISTINCT FROM ibeseech.rt_discovery_location_key(p.id,env)
    ), possible AS MATERIALIZED (
      SELECT * FROM ibeseech.rt_discovery_pairs(env,scopes,
        ARRAY(SELECT d.subject FROM changed d WHERE d.cross_viewer AND d.subject<>global_subject))
    ), viewers AS (SELECT DISTINCT v.aid FROM jsonb_to_recordset(scopes) v(aid uuid))
    SELECT d.*,ARRAY(
      SELECT v.aid FROM viewers v JOIN changed j ON j.subject=d.subject
      WHERE j.subject=global_subject OR v.aid=j.subject OR (j.cross_viewer AND (
        EXISTS (SELECT FROM ibeseech.discovery_exposure e WHERE e.viewer_id=v.aid
          AND e.subject_id=j.subject AND e.shown_at>n-interval '5 minutes')
        OR EXISTS (SELECT FROM possible m WHERE m.subject=j.subject AND m.viewer=v.aid)))
    ) AS recipients FROM due d
  LOOP
    delivered:=true;
    FOREACH viewer IN ARRAY job.recipients LOOP
      IF viewer=ANY(notified) THEN CONTINUE; END IF;
      IF ibeseech.rt_mark_dirty(env,viewer,'sync') THEN
        notified:=array_append(notified,viewer);
      ELSE
        delivered:=false;
      END IF;
    END LOOP;
    -- Preserve a concurrent newer write. Normal writes do not hold the worker lock.
    IF delivered THEN
      DELETE FROM ibeseech.rt_discovery_change c WHERE c.environment=env AND c.subject=job.subject AND c.token=job.token;
    ELSE
      UPDATE ibeseech.rt_discovery_change c SET due_at=n+interval '5 seconds'
        WHERE c.environment=env AND c.subject=job.subject AND c.token=job.token;
    END IF;
  END LOOP;
END
$$;

CREATE FUNCTION ibeseech.rt_scan_live_discovery(env text, peers jsonb)
RETURNS TABLE(fence uuid, lease bigint, hints jsonb, overflow uuid, published text, events jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE item record;
BEGIN
  IF env NOT IN ('local','development') OR jsonb_typeof(peers)<>'array'
    OR jsonb_array_length(peers)>24 THEN RETURN; END IF;
  PERFORM ibeseech.rt_discovery_dispatch(env);
  FOR item IN SELECT * FROM ibeseech.rt_scan(env,peers) LOOP
    UPDATE ibeseech.rt_connection c
    SET discovery_generation=CASE WHEN p.discovery THEN c.generation END
    FROM jsonb_to_recordset(peers) p(sid uuid,generation uuid,discovery boolean)
    WHERE c.session_id=p.sid AND c.generation=item.fence AND p.generation=item.fence AND c.environment=env
      AND c.discovery_generation IS DISTINCT FROM CASE WHEN p.discovery THEN c.generation END;
    fence:=item.fence; lease:=item.lease; hints:=item.hints; overflow:=item.overflow;
    published:=item.published; events:=item.events;
    RETURN NEXT;
  END LOOP;
END
$$;

-- Existing idle maintenance also retires private change records once their
-- entire audience has disconnected. New subscriptions establish a REST baseline.
CREATE FUNCTION ibeseech.rt_sweep_live_discovery(env text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE started timestamptz:=clock_timestamp();
BEGIN
  IF env NOT IN ('local','development') THEN RETURN; END IF;
  PERFORM ibeseech.rt_sweep(env);
  IF EXISTS (SELECT FROM ibeseech.rt_connection c WHERE c.environment=env
    AND c.generation IS NOT NULL AND c.lease_until>clock_timestamp()) THEN RETURN; END IF;
  DELETE FROM ibeseech.rt_discovery_change c WHERE (c.environment,c.subject) IN (
    SELECT j.environment,j.subject FROM ibeseech.rt_discovery_change j
    WHERE j.environment=env AND j.due_at<=started AND NOT EXISTS (
      SELECT FROM ibeseech.rt_connection live WHERE live.environment=env
        AND live.generation IS NOT NULL AND live.lease_until>clock_timestamp()
    ) ORDER BY j.due_at LIMIT 32 FOR UPDATE SKIP LOCKED
  );
  DELETE FROM ibeseech.rt_discovery_clock c WHERE c.environment=env AND c.scanned_at<=started
    AND NOT EXISTS (SELECT FROM ibeseech.rt_connection live WHERE live.environment=env
      AND live.generation IS NOT NULL AND live.lease_until>clock_timestamp());
END
$$;

REVOKE ALL ON FUNCTION ibeseech.rt_discovery_location_key(uuid,text),
  ibeseech.rt_discovery_note(text,uuid,boolean,boolean,bytea),ibeseech.rt_discovery_capture(),
  ibeseech.rt_discovery_pairs(text,jsonb,uuid[]),ibeseech.rt_discovery_deadlines(text,timestamptz),
  ibeseech.rt_discovery_dispatch(text),ibeseech.rt_scan_live_discovery(text,jsonb),
  ibeseech.rt_sweep_live_discovery(text)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.rt_scan_live_discovery(text,jsonb),
  ibeseech.rt_sweep_live_discovery(text) TO ibeseech_runtime;

CREATE OR REPLACE FUNCTION ibeseech.discovery_delivery(
  viewer_id uuid, session_id uuid, verified_digest text, request_environment text,
  filters jsonb, selected_slot integer, detail_id uuid, page_size integer, snapshot_id uuid, after_key bigint,
  expected_policy_revision integer, charge_query boolean
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  policy_revision integer := ibeseech.discovery_policy_current();
  policy jsonb := ibeseech.discovery_effective_policy(policy_revision);
  tier text;
  window_seconds integer;
  max_requests integer;
  window_time timestamptz;
  viewer_profile uuid;
  viewer_answers jsonb;
  viewer_shown text[];
  item record;
  items jsonb := '[]'::jsonb;
  delivered integer := 0;
  more boolean := false;
  band integer;
  photo_ids jsonb;
  traversal uuid := snapshot_id;
  query_scope jsonb;
  origin jsonb;
  last_key bigint;
  viewer_state jsonb;
  viewer_level integer;
  viewer_test_assurance boolean;
  viewer_results_identity_only boolean;
  viewer_intentions text[];
  viewer_interests text[];
  already_delivered jsonb:=coalesce(nullif(current_setting('ibeseech.discovery_live_omit',true),''),'[]')::jsonb;
BEGIN
  IF request_environment IS NULL OR request_environment NOT IN ('local','development') OR filters IS NULL
    OR charge_query IS NULL OR (NOT charge_query AND detail_id IS NULL)
    OR selected_slot IS NOT NULL AND selected_slot NOT BETWEEN 1 AND 10
    OR page_size NOT BETWEEN 1 AND 20
    OR (snapshot_id IS NULL) <> (after_key IS NULL)
    OR after_key < 1 OR (detail_id IS NOT NULL AND snapshot_id IS NOT NULL)
    THEN RETURN '{"outcome":"invalid"}'; END IF;
  IF expected_policy_revision IS NOT NULL AND expected_policy_revision<>policy_revision
    THEN RETURN '{"outcome":"conflict"}'; END IF;
  IF policy->>'status' IS DISTINCT FROM 'enabled'
    THEN RETURN '{"outcome":"unavailable"}'; END IF;
  PERFORM ibeseech.lock_session_account(viewer_id);
  IF NOT EXISTS (
    SELECT FROM ibeseech.account_sessions s
    JOIN ibeseech.provider_identities i ON i.id=s.identity_id AND i.account_id=s.account_id
    CROSS JOIN LATERAL ibeseech.password_account_routing(request_environment,i.issuer,i.subject) r
    WHERE s.id=session_id AND s.account_id=viewer_id AND r.account_id=viewer_id
      AND r.routing IN ('dashboard_ready','member_eligible') AND s.environment=request_environment
      AND s.state='ACTIVE' AND s.access_digest=verified_digest
      AND least(s.expires_at,s.idle_deadline,s.absolute_deadline)>statement_timestamp()
      AND (s.refresh_until IS NULL OR s.refresh_until>statement_timestamp())
  ) OR NOT ibeseech.discovery_member_eligible(viewer_id,request_environment)
    THEN RETURN '{"outcome":"unavailable"}'; END IF;
  viewer_level:=ibeseech.verification_genuine_level(request_environment,viewer_id,statement_timestamp());
  IF viewer_level IS NULL THEN RETURN '{"outcome":"unavailable"}'; END IF;
  -- A current staff attestation opts an otherwise Level 0 member into isolated
  -- verified-cohort testing. Genuine assurance and badge projection stay independent.
  viewer_test_assurance:=viewer_level=0
    AND ibeseech.verification_development_evidence(request_environment,viewer_id);
  tier := ibeseech.discovery_tier(viewer_id,request_environment);
  IF NOT ibeseech.discovery_filters_valid(filters,tier,policy)
    OR page_size>(policy #>> '{paging,maxSize}')::integer
    THEN RETURN '{"outcome":"invalid"}'; END IF;
  IF selected_slot IS NOT NULL THEN
    SELECT jsonb_build_array(x.version,x.city_id) INTO origin
      FROM ibeseech.discovery_selected_locations x
      JOIN ibeseech.member_profiles p ON p.id=x.profile_id
      JOIN ibeseech.location_catalog c ON c.version=x.version AND c.active
      JOIN ibeseech.location_city_reference city ON (city.version,city.geoname_id)=(x.version,x.city_id)
      WHERE p.account_id=viewer_id AND x.slot=selected_slot AND tier<>'free'
        AND x.slot <= (policy #>> ARRAY['location','maxSelected',tier])::integer
        AND ibeseech.discovery_market_active(request_environment,city.market_code);
    IF origin IS NULL THEN
      RETURN CASE WHEN snapshot_id IS NULL THEN '{"outcome":"invalid"}' ELSE '{"outcome":"conflict"}' END;
    END IF;
  END IF;
  IF NOT ibeseech.discovery_retention_request_ready() THEN
    IF current_setting('ibeseech.discovery_live_read',true)='true' THEN
      RETURN '{"outcome":"retryable"}'::jsonb;
    END IF;
    RETURN CASE WHEN snapshot_id IS NULL THEN '{"outcome":"unavailable"}'::jsonb
      ELSE '{"outcome":"conflict"}'::jsonb END;
  END IF;
  IF charge_query THEN
    window_seconds := (policy #>> '{queryBudget,windowSeconds}')::integer;
    max_requests := (policy #>> '{queryBudget,maxRequests}')::integer;
    IF window_seconds NOT BETWEEN 30 AND 3600 OR max_requests NOT BETWEEN 1 AND 1000
      THEN RETURN '{"outcome":"unavailable"}'; END IF;
    window_time := to_timestamp(floor(extract(epoch FROM statement_timestamp())/window_seconds)*window_seconds);
    INSERT INTO ibeseech.discovery_query_budget(account_id,window_start,requests)
      VALUES(viewer_id,window_time,1) ON CONFLICT (account_id,window_start)
      DO UPDATE SET requests=discovery_query_budget.requests+1
      WHERE discovery_query_budget.requests<max_requests;
    IF NOT FOUND THEN RETURN jsonb_build_object('outcome','rate_limited','retryAfterSeconds',
      greatest(1,ceil(extract(epoch FROM window_time+make_interval(secs=>window_seconds)-statement_timestamp()))::integer)); END IF;
  END IF;
  -- Preserve the existing session idle bookkeeping. Presence never uses this value.
  IF detail_id IS NULL AND snapshot_id IS NULL
    AND current_setting('ibeseech.discovery_live_read',true) IS DISTINCT FROM 'true' THEN
    UPDATE ibeseech.account_sessions s SET last_seen_at=statement_timestamp(),
      idle_deadline=statement_timestamp()+interval '720 hours'
    WHERE s.id=session_id AND s.account_id=viewer_id
      AND s.last_seen_at < date_trunc('day',statement_timestamp(),'UTC');
  END IF;
  SELECT p.id,ibeseech.discovery_profile_answers(d.answers,
      ibeseech.onboarding_configuration_fields(ibeseech.onboarding_configuration_effective(viewer_id))),
      coalesce(v.shown,ibeseech.discovery_default_shown()),coalesce(v.results_identity_only,false),
      jsonb_build_array(pref.revision,geo.scope,v.revision,d.revision)
    INTO viewer_profile,viewer_answers,viewer_shown,viewer_results_identity_only,viewer_state
    FROM ibeseech.member_profiles p JOIN ibeseech.onboarding_drafts d ON d.profile_id=p.id
    LEFT JOIN ibeseech.member_profile_privacy v ON v.profile_id=p.id
    LEFT JOIN ibeseech.dating_preferences pref ON pref.profile_id=p.id
    CROSS JOIN LATERAL ibeseech.location_origin(p.id,request_environment,selected_slot) geo
    WHERE p.account_id=viewer_id;
  IF NOT FOUND THEN
    RETURN CASE WHEN snapshot_id IS NULL THEN '{"outcome":"unavailable"}'::jsonb
      ELSE '{"outcome":"conflict"}'::jsonb END;
  END IF;
  viewer_intentions := ibeseech.discovery_csv(viewer_answers->>'relationshipIntentions');
  viewer_interests := ibeseech.discovery_csv(viewer_answers->>'interests');
  IF detail_id IS NULL THEN
    query_scope := jsonb_build_array(request_environment,policy_revision,
      ibeseech.onboarding_configuration_current(),tier,origin,filters,page_size,viewer_state,viewer_level,viewer_test_assurance,viewer_results_identity_only);
    IF already_delivered<>'[]'::jsonb THEN query_scope:=query_scope||jsonb_build_array(already_delivered); END IF;
    IF traversal IS NULL THEN
      traversal := gen_random_uuid();
      INSERT INTO ibeseech.discovery_page_snapshots VALUES
        (traversal,viewer_id,session_id,query_scope,statement_timestamp()+interval '5 minutes');
    ELSIF NOT EXISTS (SELECT FROM ibeseech.discovery_page_snapshots p
      WHERE p.id=traversal AND p.viewer_id=discovery_delivery.viewer_id
        AND p.session_id=discovery_delivery.session_id AND p.scope=query_scope
        AND p.expires_at>statement_timestamp())
    THEN RETURN '{"outcome":"conflict"}'; END IF;
  END IF;

  FOR item IN
    WITH viewer_geo AS MATERIALIZED (
      -- Resolve again in the candidate statement so a concurrently committed
      -- location or market change cannot be hidden by the earlier scope read.
      SELECT v.point,v.kind,v.fresh,ibeseech.discovery_radius_miles(viewer_profile) AS radius,
        l.accuracy_metres
      FROM ibeseech.location_origin(viewer_profile,request_environment,selected_slot) v
      JOIN ibeseech.location_resolution_input l ON l.profile_id=viewer_profile
    ), candidates AS MATERIALIZED (
      SELECT a.id AS member_id,p.id AS profile_id,d.answers,
        coalesce(v.shown,ibeseech.discovery_default_shown()) AS shown,
        coalesce(v.shown && ARRAY['online','recentlyActive'],false) AS shares_activity,
        coalesce(v.verified_only,false) AS verified_only,
        ibeseech.discovery_age(d.answers->>'birthDate') AS age_years
      FROM ibeseech.accounts a
      JOIN ibeseech.member_profiles p ON p.account_id=a.id
      JOIN ibeseech.onboarding_drafts d ON d.profile_id=p.id
      LEFT JOIN ibeseech.member_profile_privacy v ON v.profile_id=p.id
      LEFT JOIN ibeseech.dating_preferences pref ON pref.profile_id=p.id
      LEFT JOIN ibeseech.dating_preferences viewer_pref ON viewer_pref.profile_id=viewer_profile
      WHERE a.id<>viewer_id AND (detail_id IS NULL OR a.id=detail_id)
        AND a.lifecycle='ACTIVE' AND a.onboarding_completed_at<=statement_timestamp()
        AND NOT (already_delivered ? a.id::text AND EXISTS (SELECT FROM ibeseech.discovery_exposure exposure
          WHERE exposure.viewer_id=discovery_delivery.viewer_id AND exposure.subject_id=a.id
            AND exposure.shown_at>statement_timestamp()-interval '5 minutes'))
        AND coalesce(v.mode,'standard')='standard' AND NOT coalesce(v.paused,false)
        AND NOT EXISTS (SELECT FROM ibeseech.discovery_blocks b
          WHERE (b.blocker_id=viewer_id AND b.blocked_id=a.id)
             OR (b.blocker_id=a.id AND b.blocked_id=viewer_id))
        AND (discovery_delivery.snapshot_id IS NULL OR EXISTS (SELECT FROM ibeseech.discovery_page_keys k
          WHERE k.snapshot_id=traversal AND k.subject_id=a.id AND k.key>after_key))
        AND ibeseech.discovery_preference_accepts(viewer_answers->>'datingPreference',d.answers->>'sex')
        AND ibeseech.discovery_preference_accepts(d.answers->>'datingPreference',viewer_answers->>'sex')
        AND ((coalesce(viewer_pref.answers #>> '{modes,relationshipIntentions}','flexible')<>'required'
          AND coalesce(pref.answers #>> '{modes,relationshipIntentions}','flexible')<>'required')
          OR viewer_intentions && ibeseech.discovery_csv(d.answers->>'relationshipIntentions'))
        AND (NOT filters ? 'age' OR ibeseech.discovery_age(d.answers->>'birthDate')
          BETWEEN (filters->'age'->>0)::integer AND (filters->'age'->>1)::integer)
    ), nearby AS MATERIALIZED (
      -- Every effective subject origin must come from one of these points.
      -- A possible match still needs full live origin resolution and both radii.
      SELECT c.*
      FROM candidates c CROSS JOIN viewer_geo v
      JOIN ibeseech.location_resolution_input l ON l.profile_id=c.profile_id
      LEFT JOIN ibeseech.location_city_reference city ON (city.version,city.geoname_id)=(l.version,l.city_id)
      LEFT JOIN ibeseech.member_location_state state ON state.profile_id=c.profile_id
      WHERE v.radius IS NOT NULL
        AND (extensions.st_dwithin(v.point,l.precise_point,v.radius*1609.344)
          OR extensions.st_dwithin(v.point,coalesce(l.approximate_cell_point,l.coarse_point,city.center),v.radius*1609.344)
          OR extensions.st_dwithin(v.point,state.home_point,v.radius*1609.344)
          OR EXISTS (SELECT FROM ibeseech.discovery_selected_locations remote
            JOIN ibeseech.location_city_reference anchor
              ON (anchor.version,anchor.geoname_id)=(remote.version,remote.city_id)
            WHERE remote.profile_id=c.profile_id AND remote.slot=state.remote_slot
              AND extensions.st_dwithin(v.point,anchor.center,v.radius*1609.344)))
    ), geographic AS MATERIALIZED (
      SELECT c.*,geo.distance_metres,geo.remote_origin,v.radius AS viewer_radius
      FROM nearby c CROSS JOIN viewer_geo v
      CROSS JOIN LATERAL ibeseech.discovery_proximity_resolved(
        v.point,v.kind,v.fresh,v.radius,v.accuracy_metres,c.profile_id,request_environment) geo
      WHERE geo.within_radius
        AND (NOT geo.remote_origin OR (viewer_shown @> ARRAY['city'] AND c.shown @> ARRAY['city']))
    ), assured AS MATERIALIZED (
      SELECT g.*,ibeseech.verification_genuine_level(request_environment,g.member_id,statement_timestamp()) AS level
      FROM geographic g WHERE ibeseech.discovery_member_eligible(g.member_id,request_environment)
    ), cohort AS MATERIALIZED (
      SELECT a.*,a.level=0 AND ibeseech.verification_development_evidence(request_environment,a.member_id) AS test_active
      FROM assured a WHERE NOT viewer_results_identity_only OR a.level=2
    ), eligible AS MATERIALIZED (
      SELECT c.member_id,c.profile_id,
        -- Completed accounts always use the published onboarding revision.
        ibeseech.discovery_profile_answers(c.answers,
          (SELECT ibeseech.onboarding_configuration_fields(ibeseech.onboarding_configuration_current()))) AS answers,
        c.shown,c.distance_metres,c.remote_origin,c.viewer_radius,c.age_years,
        CASE WHEN filters ? 'minimumPhotos' THEN (SELECT count(*)::integer FROM ibeseech.profile_media m
          WHERE m.profile_id=c.profile_id AND m.kind='photo' AND m.state='review') END AS photo_count,
        c.level>=1 AS photo_verified,c.level=2 AS identity_verified,
        CASE WHEN c.shown @> ARRAY['online'] AND presence.online THEN 'online'
          WHEN c.shown @> ARRAY['recentlyActive'] AND NOT presence.online AND presence.recent
            THEN 'recently_active' END AS activity_status
      FROM cohort c
      LEFT JOIN LATERAL (
        SELECT * FROM ibeseech.member_presence_state(c.member_id,request_environment,
          (policy #>> '{presence,onlineTimeoutSeconds}')::integer,
          (policy #>> '{presence,recentlyActiveSeconds}')::integer)
        WHERE c.shares_activity
      ) presence ON true
      WHERE viewer_test_assurance=c.test_active
        AND ibeseech.discovery_verification_pair(
          CASE WHEN viewer_test_assurance THEN 1 ELSE viewer_level END,
          CASE WHEN c.test_active THEN 1 ELSE c.level END,c.verified_only)
    ), disclosed AS MATERIALIZED (
      SELECT e.*,ibeseech.discovery_disclosed_band(viewer_id,e.member_id,e.distance_metres,
        viewer_shown @> ARRAY['city','approximateDistance']
          AND e.shown @> ARRAY['city','approximateDistance'] AND e.distance_metres IS NOT NULL,e.remote_origin) AS disclosed_band
      FROM eligible e
    ), filtered AS MATERIALIZED (
      SELECT * FROM disclosed e WHERE NOT EXISTS (
        SELECT FROM jsonb_each(filters) f(id,selection)
        WHERE NOT ibeseech.discovery_filter_match(f.id,f.selection,e.answers,e.shown,
          e.age_years,e.disclosed_band,e.photo_count,e.identity_verified,coalesce(e.activity_status = 'recently_active',false)))
    ), scored AS (
      SELECT e.*,
        (policy #>> '{ranking,weights,distance}')::double precision *
          CASE WHEN e.disclosed_band IS NULL THEN 0.5 ELSE greatest(0,1-e.disclosed_band::double precision / greatest(1,least(200,
            e.viewer_radius))) END +
        (policy #>> '{ranking,weights,intentions}')::double precision *
          CASE WHEN viewer_shown @> ARRAY['relationshipIntentions'] AND e.shown @> ARRAY['relationshipIntentions']
            THEN ibeseech.discovery_jaccard(viewer_intentions,
              ibeseech.discovery_csv(e.answers->>'relationshipIntentions')) ELSE 0.5 END +
        (policy #>> '{ranking,weights,interests}')::double precision *
          CASE WHEN viewer_shown @> ARRAY['interests'] AND e.shown @> ARRAY['interests']
            THEN ibeseech.discovery_jaccard(viewer_interests,
              ibeseech.discovery_csv(e.answers->>'interests')) ELSE 0.5 END +
        (policy #>> '{ranking,weights,lifestyle}')::double precision *
          coalesce((SELECT avg(CASE WHEN viewer_answers->>field=e.answers->>field THEN 1.0 ELSE 0.0 END)
            FROM unnest(ARRAY['smoking','drinking','relationshipStructure']) field
            WHERE viewer_shown @> ARRAY[field] AND e.shown @> ARRAY[field]
              AND viewer_answers->>field IS NOT NULL AND e.answers->>field IS NOT NULL),0.5) +
        (policy #>> '{ranking,weights,fairExposure}')::double precision *
          (1.0/(1+least((policy #>> '{fairExposure,perCandidateCap}')::integer,
            (SELECT count(*) FROM ibeseech.discovery_exposure x
            WHERE x.subject_id=e.member_id AND x.shown_at > statement_timestamp() -
              make_interval(hours=>(policy #>> '{fairExposure,windowHours}')::integer))))) AS score
      FROM filtered e WHERE detail_id IS NULL AND discovery_delivery.snapshot_id IS NULL
    ), new_keys AS (
      INSERT INTO ibeseech.discovery_page_keys(snapshot_id,key,subject_id)
      SELECT traversal,row_number() OVER (ORDER BY score DESC,
        sha256(convert_to(traversal::text||member_id::text,'UTF8')),member_id),member_id FROM scored
      RETURNING key,subject_id
    ), page_keys AS (
      SELECT * FROM new_keys
      UNION ALL
      SELECT k.key,k.subject_id FROM ibeseech.discovery_page_keys k
        WHERE k.snapshot_id=traversal AND k.key>after_key
    )
    SELECT e.*,k.key AS page_key FROM filtered e LEFT JOIN page_keys k ON k.subject_id=e.member_id
    WHERE detail_id IS NOT NULL OR k.key IS NOT NULL
    ORDER BY k.key LIMIT page_size+1
  LOOP
    IF delivered>=page_size THEN more:=true; EXIT; END IF;
    band := item.disclosed_band;
    SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'kind',m.kind)
      ORDER BY m.position,m.created_at),'[]'::jsonb) INTO photo_ids
      FROM ibeseech.profile_media m WHERE m.profile_id=item.profile_id AND m.state='review';
    items := items || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'id',item.member_id,'firstName',item.answers->>'firstName','age',item.age_years,
      'media',photo_ids,
      'location',CASE WHEN item.shown @> ARRAY['city'] THEN
        (SELECT o.current_label FROM ibeseech.location_origin(item.profile_id,request_environment,NULL) o
          WHERE o.fresh AND o.kind='current') END,
      'distanceWithinMiles',band,
      'lookingFor',CASE WHEN item.shown @> ARRAY['relationshipIntentions'] THEN item.answers->>'relationshipIntentions' END,
      'activityStatus',item.activity_status,
      'recentlyActive',CASE WHEN item.activity_status='recently_active' THEN true END,
      'commonGround',jsonb_strip_nulls(jsonb_build_object(
        'interests',CASE WHEN item.shown @> ARRAY['interests']
          AND viewer_shown @> ARRAY['interests']
          AND EXISTS (SELECT FROM jsonb_array_elements(policy->'highlights') h
            WHERE h->>'templateId'='sharedInterests')
          THEN to_jsonb(ARRAY(SELECT unnest(viewer_interests)
            INTERSECT SELECT unnest(ibeseech.discovery_csv(item.answers->>'interests')))) END,
        'intentions',CASE WHEN item.shown @> ARRAY['relationshipIntentions']
          AND viewer_shown @> ARRAY['relationshipIntentions'] AND EXISTS (SELECT FROM jsonb_array_elements(policy->'highlights') h
            WHERE h->>'templateId'='sharedIntentions')
          THEN to_jsonb(ARRAY(SELECT unnest(viewer_intentions)
            INTERSECT SELECT unnest(ibeseech.discovery_csv(item.answers->>'relationshipIntentions')))) END)),
      'aboutMe',CASE WHEN item.shown @> ARRAY['biography'] THEN item.answers->>'biography' END,
      'interests',CASE WHEN item.shown @> ARRAY['interests'] THEN item.answers->>'interests' END,
      'lifestyle',ibeseech.profile_visible_fields(item.answers,item.shown) -
        ARRAY['firstName','interests','biography','relationshipIntentions','sex',
          'prompt1','prompt2','prompt3','prompt4','prompt5'],
      'photoVerified',item.photo_verified,
      'identityVerified',item.identity_verified)));
    IF detail_id IS NULL THEN
      last_key := item.page_key;
      UPDATE ibeseech.discovery_page_keys k SET impressed=true
        WHERE k.snapshot_id=traversal AND k.key=last_key AND NOT k.impressed;
      IF FOUND THEN
        INSERT INTO ibeseech.discovery_exposure(viewer_id,subject_id,shown_at)
          VALUES(viewer_id,item.member_id,statement_timestamp());
      END IF;
    END IF;
    delivered:=delivered+1;
  END LOOP;
  IF snapshot_id IS NULL AND (detail_id IS NULL OR current_setting('ibeseech.discovery_live_read',true)='true') THEN
    UPDATE ibeseech.rt_connection c
    SET discovery_slot=selected_slot,discovery_scope_generation=c.generation
    WHERE c.session_id=discovery_delivery.session_id AND c.environment=request_environment
      AND c.generation IS NOT NULL AND c.lease_until>statement_timestamp()
      AND (c.discovery_slot IS DISTINCT FROM selected_slot OR c.discovery_scope_generation IS DISTINCT FROM c.generation);
  END IF;
  RETURN jsonb_build_object('outcome','ok','revision',policy_revision,'items',items,
    'hasMore',more,'snapshotId',CASE WHEN more THEN traversal END,
    'nextKey',CASE WHEN more THEN last_key END);
END
$$;

-- Keep the legacy API and its discovery budget intact. The authenticated
-- synchronization entry point suppresses only session activity bookkeeping.
CREATE FUNCTION ibeseech.discovery_query_live(
  viewer_id uuid, session_id uuid, verified_digest text, request_environment text,
  filters jsonb, selected_slot integer, detail_id uuid, page_size integer, snapshot_id uuid,
  after_key bigint, expected_policy_revision integer, omit jsonb
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE prior text:=coalesce(current_setting('ibeseech.discovery_live_read',true),'');
  prior_omit text:=coalesce(current_setting('ibeseech.discovery_live_omit',true),''); result jsonb;
BEGIN
  IF jsonb_typeof(omit) IS DISTINCT FROM 'array' OR jsonb_array_length(omit)>64
    OR (detail_id IS NOT NULL AND omit<>'[]'::jsonb)
  THEN RETURN '{"outcome":"invalid"}'; END IF;
  PERFORM set_config('ibeseech.discovery_live_read','true',true);
  PERFORM set_config('ibeseech.discovery_live_omit',omit::text,true);
  result:=ibeseech.discovery_query(viewer_id,session_id,verified_digest,request_environment,
    filters,selected_slot,detail_id,page_size,snapshot_id,after_key,expected_policy_revision);
  PERFORM set_config('ibeseech.discovery_live_read',prior,true);
  PERFORM set_config('ibeseech.discovery_live_omit',prior_omit,true);
  RETURN result;
END
$$;
REVOKE ALL ON FUNCTION ibeseech.discovery_query_live(uuid,uuid,text,text,jsonb,integer,uuid,integer,uuid,bigint,integer,jsonb)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.discovery_query_live(uuid,uuid,text,text,jsonb,integer,uuid,integer,uuid,bigint,integer,jsonb)
  TO ibeseech_runtime;

COMMIT;
