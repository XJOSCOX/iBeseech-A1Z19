BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Discovery foundation requires the dedicated migrator' USING ERRCODE='42501'; END IF;
END
$owner$;

CREATE TABLE ibeseech.discovery_policy_versions (
  revision integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  settings jsonb NOT NULL CHECK (jsonb_typeof(settings)='object'),
  previous_revision integer REFERENCES ibeseech.discovery_policy_versions(revision),
  restored_from integer REFERENCES ibeseech.discovery_policy_versions(revision),
  published_by uuid REFERENCES ibeseech.authorization_staff(id),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 200),
  published_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
CREATE TABLE ibeseech.discovery_policy_head (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  revision integer NOT NULL REFERENCES ibeseech.discovery_policy_versions(revision)
);
CREATE TABLE ibeseech.discovery_policy_draft (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  generation integer NOT NULL CHECK (generation>0),
  base_revision integer NOT NULL REFERENCES ibeseech.discovery_policy_versions(revision),
  settings jsonb NOT NULL CHECK (jsonb_typeof(settings)='object'),
  changed_by uuid NOT NULL REFERENCES ibeseech.authorization_staff(id)
);

-- A durable evidence interface. Development attestations are scoped to their
-- environment and cannot satisfy Production verification or create a public badge.
CREATE TABLE ibeseech.discovery_verification_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES ibeseech.accounts(id) ON DELETE RESTRICT,
  environment text NOT NULL CHECK (environment IN ('local','development','staging','production')),
  level text NOT NULL CHECK (level IN ('photo','identity')),
  issuer text NOT NULL CHECK (issuer IN ('development_attestation','p12')),
  issued_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  expires_at timestamptz NOT NULL CHECK (isfinite(expires_at)),
  revoked_at timestamptz,
  CHECK (expires_at>issued_at AND (revoked_at IS NULL OR revoked_at>=issued_at)),
  CHECK (issuer<>'development_attestation' OR environment IN ('local','development'))
);
CREATE INDEX discovery_verification_active_idx ON ibeseech.discovery_verification_evidence
  (account_id,environment,level,expires_at) WHERE revoked_at IS NULL;

CREATE TABLE ibeseech.discovery_entitlement_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES ibeseech.accounts(id) ON DELETE RESTRICT,
  environment text NOT NULL CHECK (environment IN ('local','development','staging','production')),
  tier text NOT NULL CHECK (tier IN ('free','gold','platinum')),
  issuer text NOT NULL CHECK (issuer IN ('development_attestation','subscription')),
  issued_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  expires_at timestamptz NOT NULL CHECK (isfinite(expires_at)),
  revoked_at timestamptz,
  CHECK (expires_at>issued_at AND (revoked_at IS NULL OR revoked_at>=issued_at)),
  CHECK (issuer<>'development_attestation' OR environment IN ('local','development'))
);
CREATE INDEX discovery_entitlement_active_idx ON ibeseech.discovery_entitlement_evidence
  (account_id,environment,expires_at) WHERE revoked_at IS NULL;

CREATE TABLE ibeseech.discovery_exposure (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  viewer_id uuid NOT NULL REFERENCES ibeseech.accounts(id) ON DELETE RESTRICT,
  subject_id uuid NOT NULL REFERENCES ibeseech.accounts(id) ON DELETE RESTRICT,
  shown_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  CHECK (viewer_id<>subject_id)
);
CREATE INDEX discovery_exposure_subject_time_idx ON ibeseech.discovery_exposure(subject_id,shown_at);
CREATE INDEX discovery_exposure_pair_time_idx ON ibeseech.discovery_exposure(viewer_id,subject_id,shown_at);

DO $access$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['discovery_policy_versions','discovery_policy_head',
    'discovery_policy_draft','discovery_verification_evidence',
    'discovery_entitlement_evidence','discovery_exposure'] LOOP
    EXECUTE format('ALTER TABLE ibeseech.%I ENABLE ROW LEVEL SECURITY',relation);
    EXECUTE format('ALTER TABLE ibeseech.%I FORCE ROW LEVEL SECURITY',relation);
    EXECUTE format('REVOKE ALL ON ibeseech.%I FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime',relation);
    EXECUTE format('CREATE POLICY discovery_owner ON ibeseech.%I TO ibeseech_migrator USING (true) WITH CHECK (true)',relation);
  END LOOP;
END
$access$;

CREATE FUNCTION ibeseech.discovery_profile_questions() RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT '[{"key":"cannabis","max":160,"required":false,"enabled":true,"options":["never","sometimes","regularly"]},{"key":"pets","max":160,"required":false,"enabled":true,"options":["no_pets","dog","cat","other"],"multiple":true},{"key":"fitness","max":160,"required":false,"enabled":true,"options":["rarely","sometimes","regularly"]},{"key":"diet","max":160,"required":false,"enabled":true,"options":["omnivore","vegetarian","vegan","pescatarian","other"]},{"key":"zodiac","max":160,"required":false,"enabled":true,"options":["aries","taurus","gemini","cancer","leo","virgo","libra","scorpio","sagittarius","capricorn","aquarius","pisces"]},{"key":"loveLanguage","max":160,"required":false,"enabled":true,"options":["words_of_affirmation","quality_time","physical_touch","acts_of_service","receiving_gifts"]},{"key":"communicationStyle","max":160,"required":false,"enabled":true,"options":["in_person","phone_calls","video_calls","texting"]},{"key":"personalityType","max":160,"required":false,"enabled":true,"options":["introvert","ambivert","extrovert"]},{"key":"occupationCategory","max":160,"required":false,"enabled":true,"options":["arts","business","education","healthcare","hospitality","public_service","science","technology","trades","student","other"]}]'::jsonb
$$;
REVOKE ALL ON FUNCTION ibeseech.discovery_profile_questions()
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

WITH policy AS (
  SELECT '{"revision":1,"status":"enabled","algorithmVersion":1,"ranking":{"weights":{"distance":40,"intentions":25,"interests":20,"lifestyle":10,"fairExposure":5}},"distance":{"bandsMiles":[5,10,25,50,100,200],"disclosureEpochHours":24},"filters":[{"filterId":"age","enabled":true,"allowedTiers":["free","gold","platinum"],"valueType":"range","allowedValues":[],"selectionLimit":1},{"filterId":"distance","enabled":true,"allowedTiers":["free","gold","platinum"],"valueType":"range","allowedValues":[],"selectionLimit":1},{"filterId":"datingCategory","enabled":true,"allowedTiers":["free","gold","platinum"],"valueType":"selection","allowedValues":["man","woman"],"selectionLimit":1},{"filterId":"relationshipIntentions","enabled":true,"allowedTiers":["free","gold","platinum"],"valueType":"selection","allowedValues":["marriage","life_partner","long_term","short_term","casual","friendship","exploring","undecided"],"selectionLimit":10},{"filterId":"relationshipStructure","enabled":true,"allowedTiers":["free","gold","platinum"],"valueType":"selection","allowedValues":["monogamous","non_monogamous","open","polyamorous","undecided"],"selectionLimit":1},{"filterId":"children","enabled":true,"allowedTiers":["free","gold","platinum"],"valueType":"selection","allowedValues":["have_children","no_children"],"selectionLimit":1},{"filterId":"familyPlans","enabled":true,"allowedTiers":["free","gold","platinum"],"valueType":"selection","allowedValues":["want_children","dont_want_children","open_to_children","undecided"],"selectionLimit":1},{"filterId":"religion","enabled":true,"allowedTiers":["free","gold","platinum"],"valueType":"selection","allowedValues":["christian","muslim","jewish","hindu","buddhist","sikh","jain","bahai","shinto","taoist","traditional_faith","spiritual","agnostic","atheist","no_religion","other"],"selectionLimit":1},{"filterId":"languages","enabled":true,"allowedTiers":["free","gold","platinum"],"valueType":"selection","allowedValues":["lang_en","lang_es","lang_fr","lang_ht","lang_pt","lang_de","lang_it","lang_nl","lang_ar","lang_zh","lang_hi","lang_bn","lang_id","lang_ja","lang_ko","lang_ru","lang_vi","lang_tr","lang_ur","lang_sw","lang_fil","other"],"selectionLimit":10},{"filterId":"identityVerified","enabled":true,"allowedTiers":["free","gold","platinum"],"valueType":"selection","allowedValues":[],"selectionLimit":1},{"filterId":"smoking","enabled":true,"allowedTiers":["free","gold","platinum"],"valueType":"selection","allowedValues":["never_smoke","smoke_sometimes","smoke_regularly","quit_smoking"],"selectionLimit":1},{"filterId":"drinking","enabled":true,"allowedTiers":["free","gold","platinum"],"valueType":"selection","allowedValues":["never_drink","drink_sometimes","drink_regularly"],"selectionLimit":1},{"filterId":"cannabis","enabled":true,"allowedTiers":["free","gold","platinum"],"valueType":"selection","allowedValues":[],"selectionLimit":1},{"filterId":"hasBiography","enabled":true,"allowedTiers":["free","gold","platinum"],"valueType":"selection","allowedValues":[],"selectionLimit":1},{"filterId":"minimumPhotos","enabled":true,"allowedTiers":["free","gold","platinum"],"valueType":"range","allowedValues":[],"selectionLimit":1},{"filterId":"height","enabled":true,"allowedTiers":["gold","platinum"],"valueType":"range","allowedValues":[],"selectionLimit":1},{"filterId":"education","enabled":true,"allowedTiers":["gold","platinum"],"valueType":"selection","allowedValues":["no_formal_education","ged","high_school","vocational","some_college","associate","bachelor","master","doctorate","other"],"selectionLimit":1},{"filterId":"occupation","enabled":true,"allowedTiers":["gold","platinum"],"valueType":"selection","allowedValues":[],"selectionLimit":1},{"filterId":"fitness","enabled":true,"allowedTiers":["gold","platinum"],"valueType":"selection","allowedValues":[],"selectionLimit":1},{"filterId":"pets","enabled":true,"allowedTiers":["gold","platinum"],"valueType":"selection","allowedValues":[],"selectionLimit":4},{"filterId":"diet","enabled":true,"allowedTiers":["gold","platinum"],"valueType":"selection","allowedValues":[],"selectionLimit":1},{"filterId":"zodiac","enabled":true,"allowedTiers":["gold","platinum"],"valueType":"selection","allowedValues":[],"selectionLimit":1},{"filterId":"loveLanguage","enabled":true,"allowedTiers":["gold","platinum"],"valueType":"selection","allowedValues":[],"selectionLimit":1},{"filterId":"communicationStyle","enabled":true,"allowedTiers":["gold","platinum"],"valueType":"selection","allowedValues":[],"selectionLimit":1},{"filterId":"interests","enabled":true,"allowedTiers":["gold","platinum"],"valueType":"selection","allowedValues":["music","movies_tv","reading","cooking","travel","sports","fitness","outdoors","gaming","arts","photography","volunteering","pets","dancing","other"],"selectionLimit":20},{"filterId":"personalityType","enabled":true,"allowedTiers":["gold","platinum"],"valueType":"selection","allowedValues":[],"selectionLimit":1},{"filterId":"recentlyActive","enabled":true,"allowedTiers":["gold","platinum"],"valueType":"selection","allowedValues":[],"selectionLimit":1}],"savedFilters":{"free":0,"gold":3,"platinum":10},"highlights":[{"templateId":"sharedInterests","visibleFieldIds":["interests"]},{"templateId":"sharedIntentions","visibleFieldIds":["relationshipIntentions"]}],"profile":{"allowedFieldOrder":["nameAge","media","verification","location","lookingFor","aboutMe","interests","lifestyle"]},"paging":{"defaultSize":10,"maxSize":20},"fairExposure":{"windowHours":24,"perCandidateCap":5},"queryBudget":{"windowSeconds":60,"maxRequests":60,"maxLocationChanges":4},"location":{"maxSelected":{"free":0,"gold":1,"platinum":10}}}'::jsonb AS settings
), baseline AS (
  INSERT INTO ibeseech.discovery_policy_versions(settings,reason)
  SELECT
    jsonb_set(settings,'{filters}',(
      SELECT jsonb_agg(CASE WHEN q.f IS NULL THEN x.f ELSE x.f || jsonb_build_object('allowedValues',q.f->'options') END
        ORDER BY x.ordinal)
      FROM jsonb_array_elements(settings->'filters') WITH ORDINALITY x(f,ordinal)
      LEFT JOIN jsonb_array_elements(ibeseech.discovery_profile_questions()) q(f)
        ON q.f->>'key'=CASE x.f->>'filterId' WHEN 'occupation' THEN 'occupationCategory' ELSE x.f->>'filterId' END
    )),
    'Accepted P7-T001 baseline' FROM policy
  RETURNING revision
)
INSERT INTO ibeseech.discovery_policy_head(revision) SELECT revision FROM baseline;

CREATE FUNCTION ibeseech.discovery_policy_current() RETURNS integer
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT revision FROM ibeseech.discovery_policy_head WHERE singleton
$$;
CREATE FUNCTION ibeseech.discovery_policy(revision_number integer) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT settings FROM ibeseech.discovery_policy_versions WHERE revision=revision_number
$$;
CREATE FUNCTION ibeseech.discovery_verified(member_id uuid, env text, required_level text)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT EXISTS (SELECT FROM ibeseech.discovery_verification_evidence e
    WHERE e.account_id=member_id AND e.environment=env AND e.level=required_level
      AND e.issued_at<=statement_timestamp() AND e.expires_at>statement_timestamp()
      AND e.revoked_at IS NULL AND
      (e.issuer='p12' OR (e.issuer='development_attestation' AND env IN ('local','development'))))
$$;
CREATE FUNCTION ibeseech.discovery_tier(member_id uuid, env text)
RETURNS text LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce((SELECT e.tier FROM ibeseech.discovery_entitlement_evidence e
    WHERE e.account_id=member_id AND e.environment=env
      AND e.issued_at<=statement_timestamp() AND e.expires_at>statement_timestamp()
      AND e.revoked_at IS NULL AND
      (e.issuer='subscription' OR (e.issuer='development_attestation' AND env IN ('local','development')))
    ORDER BY e.issued_at DESC,e.id DESC LIMIT 1),'free')
$$;

CREATE FUNCTION ibeseech.discovery_adult(birth_text text)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE birthday date;
BEGIN
  IF birth_text IS NULL OR birth_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RETURN false; END IF;
  birthday := birth_text::date;
  RETURN birthday <= ((statement_timestamp() AT TIME ZONE 'UTC')::date - interval '18 years')::date;
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN RETURN false;
END
$$;

-- This internal predicate never returns private facts to a runtime role.
CREATE FUNCTION ibeseech.discovery_member_eligible(member_id uuid, env text)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT coalesce(EXISTS (
    SELECT FROM ibeseech.accounts a
    JOIN ibeseech.member_profiles p ON p.account_id=a.id
    JOIN ibeseech.onboarding_drafts d ON d.profile_id=p.id
    JOIN ibeseech.device_dating_location l ON l.profile_id=p.id
    JOIN ibeseech.location_catalog c ON c.version=l.version AND c.active
    WHERE a.id=member_id AND a.lifecycle='ACTIVE'
      AND a.onboarding_completed_at IS NOT NULL
      AND a.onboarding_completed_at<=statement_timestamp()
      AND l.expires_at>statement_timestamp()
      AND ibeseech.discovery_adult(d.answers->>'birthDate')
      AND ibeseech.discovery_verified(a.id,env,'photo')
      AND EXISTS (SELECT FROM ibeseech.provider_identities i
        CROSS JOIN LATERAL ibeseech.password_account_routing(env,i.issuer,i.subject) r
        WHERE i.account_id=a.id AND r.account_id=a.id
          AND r.routing IN ('dashboard_ready','member_eligible'))
      AND (SELECT count(*) FROM ibeseech.profile_media m
        WHERE m.profile_id=p.id AND m.kind='photo' AND m.state='review')>=2
      AND NOT EXISTS (SELECT FROM ibeseech.member_profile_privacy v
        WHERE v.profile_id=p.id AND (v.paused OR v.mode<>'standard'))
  ),false)
$$;

REVOKE ALL ON FUNCTION ibeseech.discovery_policy_current(),
  ibeseech.discovery_policy(integer),ibeseech.discovery_verified(uuid,text,text),
  ibeseech.discovery_tier(uuid,text),ibeseech.discovery_adult(text),
  ibeseech.discovery_member_eligible(uuid,text)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;
COMMIT;
