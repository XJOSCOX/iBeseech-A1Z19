BEGIN;

CREATE FUNCTION ibeseech.staff_navigation(env text, session_digest text, maximum bigint, registration_open boolean)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  active_session ibeseech.staff_sessions;
  actor ibeseech.authorization_staff;
  areas text[] := ARRAY['','account','system-status','settings'];
  result jsonb;
BEGIN
  IF env IS NULL OR env NOT IN ('local','development') THEN RETURN '{"ok":false}'; END IF;
  PERFORM ibeseech.authorization_lock(env);
  active_session := ibeseech.staff_live_session(env,session_digest);
  actor := ibeseech.authorization_actor(env,active_session.context_id);
  IF actor.id IS NULL THEN RETURN '{"ok":false}'; END IF;
  IF coalesce(ibeseech.authorization_recent(env,active_session.context_id),false) THEN
    result := ibeseech.staff_admin_api(env,session_digest,'staff.list','{}');
    IF result->'ok' = 'true'::jsonb AND (actor.primary_role='founder' OR jsonb_array_length(result->'rows')>0) THEN
      areas := array_append(areas,'staff'); END IF;
    result := ibeseech.staff_admin_api(env,session_digest,'invitation.list','{}');
    IF result->'ok' = 'true'::jsonb AND (actor.primary_role='founder' OR result->'canInvite'='true'::jsonb OR jsonb_array_length(result->'rows')>0) THEN
      areas := array_append(areas,'invitations'); END IF;
    result := ibeseech.staff_admin_api(env,session_digest,'packages.list','{}');
    IF result->'ok' = 'true'::jsonb THEN areas := array_append(areas,'packages'); END IF;
    result := ibeseech.staff_admin_api(env,session_digest,'audit.list','{}');
    IF result->'ok' = 'true'::jsonb THEN areas := array_append(areas,'audit-logs'); END IF;
    result := ibeseech.staff_member_admin_api(env,session_digest,'member.list','{}',maximum,registration_open);
    IF result->'ok' = 'true'::jsonb THEN areas := array_append(areas,'members'); END IF;
    result := ibeseech.staff_member_admin_api(env,session_digest,'registration.status','{}',maximum,registration_open);
    IF result->'ok' = 'true'::jsonb THEN areas := array_append(areas,'configuration'); END IF;
  END IF;
  RETURN jsonb_build_object('ok',true,'areas',areas);
END;
$$;

REVOKE ALL ON FUNCTION ibeseech.staff_navigation(text,text,bigint,boolean) FROM PUBLIC, ibeseech_runtime, ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.staff_navigation(text,text,bigint,boolean) TO ibeseech_staff_runtime;

COMMIT;
