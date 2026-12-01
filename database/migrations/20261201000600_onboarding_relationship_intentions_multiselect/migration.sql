BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Profile objects require the dedicated migration role' USING ERRCODE='42501';
  END IF;
END
$owner$;
CREATE OR REPLACE FUNCTION ibeseech.onboarding_fields(required_version integer)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE required_version WHEN 1 THEN jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'key', field_key, 'max', max_characters, 'required', required, 'options', options,
    'multiple', CASE WHEN field_key IN ('relationshipIntentions','languages','interests') THEN true END,
    'educationLevels', CASE WHEN field_key='school' THEN ibeseech.onboarding_school_levels() END
  )) ORDER BY sequence) END
  FROM (VALUES
    (1,'firstName',80,true,NULL::text[]),
    (2,'sex',80,true,ARRAY['man','woman']),
    (3,'birthDate',10,true,NULL),
    (4,'datingPreference',64,true,ARRAY['men','women','both']),
    (5,'religion',100,false,ARRAY['christian','muslim','jewish','hindu','buddhist','sikh','jain',
      'bahai','shinto','taoist','traditional_faith','spiritual','agnostic','atheist','no_religion','other']),
    (6,'relationshipIntentions',100,true,ARRAY['marriage','life_partner','long_term','short_term','casual','friendship','exploring','undecided']),
    (7,'educationLevel',100,false,ARRAY['no_formal_education','ged','high_school','vocational','some_college',
      'associate','bachelor','master','doctorate','other']),
    (8,'school',160,false,NULL),
    (9,'occupation',160,false,NULL),
    (10,'smoking',80,false,ARRAY['never_smoke','smoke_sometimes','smoke_regularly','quit_smoking']),
    (11,'drinking',80,false,ARRAY['never_drink','drink_sometimes','drink_regularly']),
    (12,'relationshipStructure',64,false,ARRAY['monogamous','non_monogamous','open','polyamorous','undecided']),
    (13,'height',30,false,NULL),
    (14,'children',100,false,ARRAY['have_children','no_children']),
    (15,'familyPlans',100,false,ARRAY['want_children','dont_want_children','open_to_children','undecided']),
    (16,'languages',240,false,ARRAY['lang_en','lang_es','lang_fr','lang_ht','lang_pt','lang_de','lang_it',
      'lang_nl','lang_ar','lang_zh','lang_hi','lang_bn','lang_id','lang_ja',
      'lang_ko','lang_ru','lang_vi','lang_tr','lang_ur','lang_sw','lang_fil',
      'other']),
    (17,'interests',400,false,ARRAY['music','movies_tv','reading','cooking','travel','sports','fitness',
      'outdoors','gaming','arts','photography','volunteering','pets','dancing',
      'other']),
    (18,'biography',1500,false,NULL),
    (19,'prompt1',350,false,NULL),
    (20,'prompt2',350,false,NULL),
    (21,'prompt3',350,false,NULL),
    (22,'prompt4',350,false,NULL),
    (23,'prompt5',350,false,NULL),
    (24,'preferredAgeRange',24,false,NULL),
    (25,'preferredDistance',40,false,NULL)
  ) AS policy(sequence,field_key,max_characters,required,options);
$$;

COMMIT;
