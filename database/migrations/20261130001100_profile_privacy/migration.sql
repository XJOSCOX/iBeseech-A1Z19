BEGIN;

DO $$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Privacy requires the dedicated migrator' USING ERRCODE='42501';
  END IF;
END
$$;

CREATE TABLE ibeseech.member_profile_privacy (
  profile_id uuid PRIMARY KEY REFERENCES ibeseech.member_profiles(id),
  version integer NOT NULL CHECK (version=1),
  revision integer NOT NULL CHECK (revision>0),
  mode text NOT NULL CHECK (mode IN ('standard','incognito','matches','event')),
  verified_only boolean NOT NULL,
  paused boolean NOT NULL,
  shown text[] NOT NULL,
  last_operation uuid NOT NULL
);
ALTER TABLE ibeseech.member_profile_privacy ENABLE ROW LEVEL SECURITY;
ALTER TABLE ibeseech.member_profile_privacy FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ibeseech.member_profile_privacy FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime;
CREATE POLICY privacy_owner ON ibeseech.member_profile_privacy TO ibeseech_migrator USING (true) WITH CHECK (true);

-- Relationship, verification, review and market facts must come from server-owned authorities.
CREATE FUNCTION ibeseech.profile_visibility_allowed(
  viewer_eligible boolean, subject_eligible boolean, blocked boolean, restricted boolean,
  mode text, verified_only boolean, paused boolean, viewer_verified boolean,
  subject_initiated boolean, mutual_match boolean, shared_event boolean
) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(viewer_eligible AND subject_eligible AND NOT blocked AND NOT restricted AND NOT paused
    AND (NOT verified_only OR viewer_verified)
    AND CASE mode WHEN 'standard' THEN true WHEN 'incognito' THEN subject_initiated
      WHEN 'matches' THEN mutual_match WHEN 'event' THEN shared_event ELSE false END,false)
$$;

CREATE FUNCTION ibeseech.profile_optional_visibility_fields() RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT ARRAY['occupation','educationLevel','school','height','languages','interests','biography',
    'prompt1','prompt2','prompt3','prompt4','prompt5','city','approximateDistance']::text[]
$$;

CREATE FUNCTION ibeseech.profile_distance_band(distance_metres double precision, eligible boolean, distance_visible boolean)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE WHEN eligible AND distance_visible AND distance_metres BETWEEN 0 AND 321868.8 THEN
    CASE WHEN distance_metres<=8046.72 THEN '0-5' WHEN distance_metres<=24140.16 THEN '5-15'
      WHEN distance_metres<=48280.32 THEN '15-30' WHEN distance_metres<=96560.64 THEN '30-60'
      WHEN distance_metres<=193121.28 THEN '60-120' ELSE '120-200' END END
$$;

CREATE FUNCTION ibeseech.profile_visible_fields(answers jsonb, shown text[]) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(jsonb_object_agg(key,value),'{}') FROM jsonb_each(coalesce(answers,'{}')) answer(key,value)
  WHERE key='firstName' OR (key NOT IN ('city','approximateDistance') AND
    key=ANY(ibeseech.profile_optional_visibility_fields()) AND key=ANY(shown))
$$;

-- Internal only. The caller must supply facts from server-owned verification, market,
-- safety and relationship records. Those future authorities remain closed in Development.
CREATE FUNCTION ibeseech.profile_member_projection(
  answers jsonb, shown text[], viewer_eligible boolean, subject_eligible boolean, blocked boolean, restricted boolean,
  mode text, verified_only boolean, paused boolean, viewer_verified boolean, subject_initiated boolean,
  mutual_match boolean, shared_event boolean, viewer_city extensions.geography, subject_city extensions.geography,
  distance_visible boolean, sufficient_cohort boolean
) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE WHEN ibeseech.profile_visibility_allowed(
    viewer_eligible,subject_eligible,blocked,restricted,mode,verified_only,paused,viewer_verified,
    subject_initiated,mutual_match,shared_event
  ) THEN ibeseech.profile_visible_fields(answers,shown) || jsonb_strip_nulls(jsonb_build_object(
    'distanceBandMiles',CASE WHEN distance_visible AND sufficient_cohort
      AND shown @> ARRAY['city','approximateDistance'] AND viewer_city IS NOT NULL
      AND subject_city IS NOT NULL THEN ibeseech.profile_distance_band(
        extensions.st_distance(viewer_city,subject_city),true,true) END
  )) END
$$;

CREATE FUNCTION ibeseech.profile_privacy_command(
  owner_id uuid, session_id uuid, verified_digest text, environment_name text, change jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  base jsonb := ibeseech.onboarding_draft(owner_id,session_id,verified_digest,environment_name,1,NULL,NULL,NULL);
  allowed_fields text[] := ibeseech.profile_optional_visibility_fields();
  state ibeseech.member_profile_privacy;
  profile uuid;
  operation uuid;
  requested_mode text;
  requested_verified boolean;
  requested_paused boolean;
  requested_shown text[];
  template jsonb;
BEGIN
  IF base->>'outcome'<>'ok' THEN RETURN base; END IF;
  SELECT id INTO profile FROM ibeseech.member_profiles WHERE account_id=owner_id;
  SELECT * INTO state FROM ibeseech.member_profile_privacy p WHERE p.profile_id=profile;
  IF change IS NOT NULL THEN
    IF profile IS NULL OR jsonb_typeof(change) IS DISTINCT FROM 'object' THEN RETURN '{"outcome":"invalid"}'; END IF;
    IF (SELECT count(*) FROM jsonb_object_keys(change))<>7 OR change->'version' IS DISTINCT FROM '1'::jsonb
      OR jsonb_typeof(change->'revision') IS DISTINCT FROM 'number'
      OR coalesce(change->>'revision','') !~ '^[0-9]{1,10}$'
      OR coalesce(change->>'operationId','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      OR coalesce(change->>'mode','') NOT IN ('standard','incognito','matches','event')
      OR jsonb_typeof(change->'verifiedOnly') IS DISTINCT FROM 'boolean'
      OR jsonb_typeof(change->'paused') IS DISTINCT FROM 'boolean'
      OR jsonb_typeof(change->'shown') IS DISTINCT FROM 'array'
      THEN RETURN '{"outcome":"invalid"}'; END IF;
    IF jsonb_array_length(change->'shown')>cardinality(allowed_fields) OR EXISTS (
      SELECT FROM jsonb_array_elements(change->'shown') e
      WHERE jsonb_typeof(e)<>'string' OR NOT ((e#>>'{}')=ANY(allowed_fields))
    ) THEN RETURN '{"outcome":"invalid"}'; END IF;
    SELECT coalesce(array_agg(DISTINCT value ORDER BY value),'{}') INTO requested_shown
      FROM jsonb_array_elements_text(change->'shown') e(value);
    operation := (change->>'operationId')::uuid;
    requested_mode := change->>'mode';
    requested_verified := (change->>'verifiedOnly')::boolean;
    requested_paused := (change->>'paused')::boolean;
    IF state.last_operation=operation THEN
      IF (requested_mode,requested_verified,requested_paused,requested_shown) IS DISTINCT FROM
        (state.mode,state.verified_only,state.paused,state.shown) THEN RETURN '{"outcome":"conflict"}'; END IF;
    ELSE
      IF (change->>'revision')::bigint IS DISTINCT FROM coalesce(state.revision,0)::bigint OR
        coalesce(state.revision,0)>=2147483647 THEN RETURN '{"outcome":"conflict"}'; END IF;
      INSERT INTO ibeseech.member_profile_privacy VALUES(profile,1,1,requested_mode,requested_verified,
        requested_paused,requested_shown,operation)
      ON CONFLICT (profile_id) DO UPDATE SET revision=member_profile_privacy.revision+1,mode=excluded.mode,
        verified_only=excluded.verified_only,paused=excluded.paused,shown=excluded.shown,last_operation=excluded.last_operation
      RETURNING * INTO state;
    END IF;
  END IF;
  template := ibeseech.profile_visible_fields(base->'answers',coalesce(state.shown,'{}'));
  RETURN jsonb_build_object('outcome','ok','version',1,'revision',coalesce(state.revision,0),
    'mode',coalesce(state.mode,'standard'),'verifiedOnly',coalesce(state.verified_only,false),
    'paused',coalesce(state.paused,false),'shown',coalesce(state.shown,'{}'),'optionalFields',allowed_fields,
    'preview',template,'publicationAvailable',false);
END
$$;

-- Keep the original P5 authorization, inputs and projection. Add minimal status only after its authorization succeeds.
CREATE FUNCTION ibeseech.staff_member_profile_admin_api(
  env text, session_digest text, operation text, input jsonb, env_maximum bigint, registration_available boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  result jsonb := ibeseech.staff_member_admin_api(env,session_digest,operation,input,env_maximum,registration_available);
  staff_session ibeseech.staff_sessions;
  staff ibeseech.authorization_staff;
  member_id uuid;
  status text;
BEGIN
  IF operation<>'member.detail' OR result->'ok' IS DISTINCT FROM 'true'::jsonb THEN RETURN result; END IF;
  member_id := (result->'member'->>'id')::uuid;
  staff_session := ibeseech.staff_live_session(env,session_digest);
  staff := ibeseech.authorization_actor(env,staff_session.context_id);
  SELECT CASE WHEN a.onboarding_completed_at IS NOT NULL THEN 'complete'
    WHEN d.revision IS NOT NULL THEN 'in_progress' ELSE 'not_started' END INTO status
  FROM ibeseech.accounts a LEFT JOIN ibeseech.member_profiles p ON a.id=p.account_id
    LEFT JOIN ibeseech.onboarding_drafts d ON d.profile_id=p.id WHERE a.id=member_id;
  PERFORM ibeseech.authorization_append_audit(env,staff.id,member_id,staff_session.context_id,'member.onboarding.status','allowed');
  RETURN jsonb_set(result,'{member,onboardingStatus}',to_jsonb(status));
END
$$;

REVOKE ALL ON FUNCTION ibeseech.profile_visibility_allowed(boolean,boolean,boolean,boolean,text,boolean,boolean,boolean,boolean,boolean,boolean),
  ibeseech.profile_optional_visibility_fields(), ibeseech.profile_distance_band(double precision,boolean,boolean),
  ibeseech.profile_visible_fields(jsonb,text[]),
  ibeseech.profile_member_projection(jsonb,text[],boolean,boolean,boolean,boolean,text,boolean,boolean,boolean,boolean,boolean,boolean,extensions.geography,extensions.geography,boolean,boolean),
  ibeseech.profile_privacy_command(uuid,uuid,text,text,jsonb),
  ibeseech.staff_member_profile_admin_api(text,text,text,jsonb,bigint,boolean) FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.profile_privacy_command(uuid,uuid,text,text,jsonb) TO ibeseech_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.staff_member_profile_admin_api(text,text,text,jsonb,bigint,boolean) TO ibeseech_staff_runtime;
COMMIT;
