BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'New profile sharing defaults require the dedicated migrator' USING ERRCODE='42501'; END IF;
END
$owner$;

CREATE FUNCTION ibeseech.initialize_new_profile_sharing()
RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  INSERT INTO ibeseech.member_profile_privacy
    (profile_id,version,revision,mode,verified_only,paused,shown,last_operation)
  VALUES (
    NEW.id,1,1,'standard',false,false,
    ARRAY(
      SELECT field FROM unnest(ARRAY[
        'approximateDistance','biography','city','communicationStyle','diet','drinking','educationLevel',
        'fitness','height','interests','languages','loveLanguage','occupation','occupationCategory','personalityType',
        'pets','relationshipIntentions','school','smoking','zodiac'
      ]::text[]) AS defaults(field)
      WHERE field=ANY(ibeseech.profile_optional_visibility_fields())
      ORDER BY field
    ),
    gen_random_uuid()
  );
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION ibeseech.initialize_new_profile_sharing()
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

-- Insert only with a new profile. An existing profile with no row retains its prior fallback.
CREATE TRIGGER initialize_new_profile_sharing
AFTER INSERT ON ibeseech.member_profiles
FOR EACH ROW EXECUTE FUNCTION ibeseech.initialize_new_profile_sharing();

COMMIT;
