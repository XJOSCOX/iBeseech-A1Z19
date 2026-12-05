BEGIN;

DO $owner$
BEGIN
  IF current_user <> 'ibeseech_migrator' OR EXISTS (
    SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)
  ) THEN RAISE EXCEPTION 'Real-time foundation requires the dedicated migrator' USING ERRCODE='42501'; END IF;
END
$owner$;

CREATE TABLE ibeseech.rt_connection (
  session_id uuid PRIMARY KEY REFERENCES ibeseech.account_sessions(id) ON DELETE CASCADE,
  environment text NOT NULL CHECK (environment IN ('local','development')),
  generation uuid,
  lease_until timestamptz NOT NULL,
  attempts integer NOT NULL CHECK (attempts BETWEEN 1 AND 6),
  reset_at timestamptz NOT NULL
);
CREATE INDEX rt_connection_expiry ON ibeseech.rt_connection(environment,reset_at,lease_until);

CREATE TABLE ibeseech.rt_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment text NOT NULL CHECK (environment IN ('local','development')),
  account_id uuid NOT NULL REFERENCES ibeseech.accounts(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope='account'),
  operation uuid NOT NULL,
  revision bigint NOT NULL CHECK (revision > 0),
  created_at timestamptz NOT NULL,
  ready_at timestamptz NOT NULL,
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 12),
  claim_id uuid,
  claim_until timestamptz,
  published_at timestamptz,
  quarantined boolean NOT NULL DEFAULT false,
  CHECK ((claim_id IS NULL) = (claim_until IS NULL)),
  UNIQUE (environment,account_id,scope,operation),
  UNIQUE (environment,account_id,scope,revision)
);
CREATE INDEX rt_outbox_ready ON ibeseech.rt_outbox(environment,ready_at,id)
  WHERE published_at IS NULL AND NOT quarantined;
CREATE INDEX rt_outbox_published ON ibeseech.rt_outbox(environment,published_at)
  WHERE published_at IS NOT NULL;
CREATE INDEX rt_outbox_claim ON ibeseech.rt_outbox(environment,claim_until,claim_id)
  WHERE claim_id IS NOT NULL;

-- Publication history survives retention cleanup. Each account/environment has
-- at most one boundary, removed by the existing account deletion lifecycle.
CREATE TABLE ibeseech.rt_stream (
  environment text NOT NULL CHECK (environment IN ('local','development')),
  account_id uuid NOT NULL REFERENCES ibeseech.accounts(id) ON DELETE CASCADE,
  admitted bigint NOT NULL CHECK (admitted>0),
  published bigint NOT NULL DEFAULT 0 CHECK (published BETWEEN 0 AND admitted),
  PRIMARY KEY (environment,account_id)
);

CREATE TABLE ibeseech.rt_dirty (
  environment text NOT NULL CHECK (environment IN ('local','development')),
  account_id uuid NOT NULL REFERENCES ibeseech.accounts(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('account','sync')),
  epoch uuid NOT NULL DEFAULT gen_random_uuid(),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision>0),
  due_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (environment,account_id,scope)
);
CREATE INDEX rt_dirty_expiry ON ibeseech.rt_dirty(environment,expires_at);
CREATE TABLE ibeseech.rt_dirty_overflow (
  environment text PRIMARY KEY CHECK (environment IN ('local','development')),
  epoch uuid NOT NULL DEFAULT gen_random_uuid(),
  expires_at timestamptz NOT NULL
);

DO $security$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['rt_connection','rt_outbox','rt_stream','rt_dirty','rt_dirty_overflow'] LOOP
    EXECUTE format('ALTER TABLE ibeseech.%I ENABLE ROW LEVEL SECURITY',relation);
    EXECUTE format('ALTER TABLE ibeseech.%I FORCE ROW LEVEL SECURITY',relation);
    EXECUTE format('REVOKE ALL ON ibeseech.%I FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime',relation);
    EXECUTE format('CREATE POLICY rt_owner ON ibeseech.%I TO ibeseech_migrator USING (true) WITH CHECK (true)',relation);
  END LOOP;
END
$security$;

-- Access digest is revalidated in the database and is never returned to clients.
CREATE FUNCTION ibeseech.rt_actor(sid uuid, aid uuid, digest text, env text)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT least(s.expires_at,s.absolute_deadline,s.idle_deadline,s.provider_expires_at)
  FROM ibeseech.account_sessions s
  JOIN ibeseech.provider_identities i ON i.id=s.identity_id AND i.account_id=s.account_id
  CROSS JOIN LATERAL ibeseech.password_account_routing(env,i.issuer,i.subject) r
  WHERE s.id=sid AND s.account_id=aid AND s.environment=env AND s.access_digest=digest
    AND s.state='ACTIVE' AND r.account_id=aid AND r.routing IN ('dashboard_ready','member_eligible')
    AND least(s.expires_at,s.absolute_deadline,s.idle_deadline,s.provider_expires_at)>statement_timestamp()
    AND (s.refresh_until IS NULL OR s.refresh_until>statement_timestamp())
$$;

CREATE FUNCTION ibeseech.rt_connect(sid uuid, aid uuid, digest text, env text, fence uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE until_at timestamptz; n timestamptz;
BEGIN
  IF env NOT IN ('local','development') OR fence IS NULL THEN RETURN NULL; END IF;
  PERFORM ibeseech.lock_session_account(aid);
  IF NOT pg_try_advisory_xact_lock(30575,CASE WHEN env='local' THEN 1 ELSE 2 END) THEN
    RETURN jsonb_build_object('retry',1);
  END IF;
  IF NOT EXISTS (SELECT FROM ibeseech.rt_connection WHERE session_id=sid)
    AND (SELECT count(*) FROM ibeseech.rt_connection WHERE environment=env)>=2048 THEN
    RETURN jsonb_build_object('retry',15);
  END IF;
  PERFORM FROM ibeseech.rt_connection WHERE session_id=sid FOR UPDATE;
  until_at := ibeseech.rt_actor(sid,aid,digest,env);
  n := clock_timestamp();
  IF until_at IS NULL OR until_at<=n THEN RETURN NULL; END IF;
  INSERT INTO ibeseech.rt_connection(session_id,environment,generation,lease_until,attempts,reset_at)
  VALUES(sid,env,fence,least(until_at,n+interval '15 seconds'),1,n+interval '1 minute')
  ON CONFLICT(session_id) DO UPDATE SET
    generation=excluded.generation,lease_until=excluded.lease_until,
    attempts=CASE WHEN rt_connection.reset_at<=n THEN 1 ELSE rt_connection.attempts+1 END,
    reset_at=CASE WHEN rt_connection.reset_at<=n THEN excluded.reset_at ELSE rt_connection.reset_at END
  WHERE (rt_connection.generation IS NULL OR rt_connection.lease_until<=n)
    AND (rt_connection.reset_at<=n OR rt_connection.attempts<6);
  IF NOT FOUND THEN RETURN jsonb_build_object('retry',15); END IF;
  RETURN jsonb_build_object('until',extract(epoch FROM until_at)*1000,
    'lease',extract(epoch FROM least(until_at,n+interval '15 seconds'))*1000);
END
$$;

CREATE FUNCTION ibeseech.rt_disconnect(sid uuid, fence uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  UPDATE ibeseech.rt_connection SET generation=NULL,lease_until=clock_timestamp()
  WHERE session_id=sid AND generation=fence
$$;

-- Internal producer interface. Only explicit feature transactions may call it.
-- Revision is owned by the committing domain and must be monotonic per scope.
CREATE FUNCTION ibeseech.rt_admit(env text, aid uuid, topic text, ident uuid, rev bigint)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE prior ibeseech.rt_outbox; event_id uuid;
BEGIN
  IF env NOT IN ('local','development') OR topic IS DISTINCT FROM 'account'
    OR ident IS NULL OR rev IS NULL OR rev<1 THEN RAISE EXCEPTION 'Invalid event' USING ERRCODE='22023'; END IF;
  IF NOT pg_try_advisory_xact_lock(30572,CASE WHEN env='local' THEN 1 ELSE 2 END) THEN
    RAISE EXCEPTION 'Real-time admission busy' USING ERRCODE='55P03';
  END IF;
  SELECT * INTO prior FROM ibeseech.rt_outbox o WHERE (o.environment,o.account_id,o.scope,o.operation)=(env,aid,topic,ident);
  IF FOUND THEN
    IF prior.revision<>rev THEN RAISE EXCEPTION 'Conflicting event' USING ERRCODE='22023'; END IF;
    RETURN prior.id;
  END IF;
  IF EXISTS(SELECT FROM ibeseech.rt_stream h WHERE (h.environment,h.account_id)=(env,aid) AND h.admitted>=rev)
    THEN RAISE EXCEPTION 'Out-of-order event' USING ERRCODE='22023'; END IF;
  IF (SELECT count(*) FROM ibeseech.rt_outbox o WHERE o.environment=env)>=2048 THEN
    RAISE EXCEPTION 'Real-time queue full' USING ERRCODE='55P03';
  END IF;
  INSERT INTO ibeseech.rt_stream(environment,account_id,admitted) VALUES(env,aid,rev)
    ON CONFLICT(environment,account_id) DO UPDATE SET admitted=excluded.admitted;
  INSERT INTO ibeseech.rt_outbox(environment,account_id,scope,operation,revision,created_at,ready_at)
  VALUES(env,aid,topic,ident,rev,clock_timestamp(),clock_timestamp()) RETURNING id INTO event_id;
  RETURN event_id;
END
$$;

CREATE FUNCTION ibeseech.rt_mark_dirty(env text, aid uuid, topic text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE n timestamptz := clock_timestamp();
BEGIN
  IF env NOT IN ('local','development') OR topic NOT IN ('account','sync') THEN RETURN false; END IF;
  IF NOT pg_try_advisory_xact_lock(30573,CASE WHEN env='local' THEN 1 ELSE 2 END) THEN RETURN false; END IF;
  IF NOT EXISTS(SELECT FROM ibeseech.rt_dirty d WHERE (d.environment,d.account_id,d.scope)=(env,aid,topic))
    AND (SELECT count(*) FROM ibeseech.rt_dirty d WHERE d.environment=env)>=512 THEN
    INSERT INTO ibeseech.rt_dirty_overflow VALUES(env,gen_random_uuid(),n+interval '60 seconds')
    ON CONFLICT(environment) DO UPDATE SET epoch=excluded.epoch,expires_at=excluded.expires_at
      WHERE rt_dirty_overflow.expires_at<=n;
    RETURN false;
  END IF;
  INSERT INTO ibeseech.rt_dirty(environment,account_id,scope,due_at,expires_at)
  VALUES(env,aid,topic,n+interval '250 milliseconds',n+interval '60 seconds')
  ON CONFLICT(environment,account_id,scope) DO UPDATE SET
    epoch=CASE WHEN rt_dirty.expires_at<=n THEN excluded.epoch ELSE rt_dirty.epoch END,
    revision=CASE WHEN rt_dirty.expires_at<=n THEN 1 ELSE rt_dirty.revision+1 END,
    due_at=CASE WHEN rt_dirty.due_at>n THEN rt_dirty.due_at ELSE excluded.due_at END,
    expires_at=excluded.expires_at;
  RETURN true;
END
$$;

CREATE FUNCTION ibeseech.rt_claim(env text, fence uuid)
RETURNS SETOF uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE n timestamptz := clock_timestamp();
BEGIN
  IF fence IS NULL OR env NOT IN ('local','development')
    OR NOT pg_try_advisory_xact_lock(30574,CASE WHEN env='local' THEN 1 ELSE 2 END) THEN RETURN; END IF;
  IF (SELECT count(DISTINCT claim_id) FROM ibeseech.rt_outbox WHERE environment=env AND claim_until>n)>=4
    OR EXISTS(SELECT FROM ibeseech.rt_outbox WHERE environment=env AND claim_id=fence AND claim_until>n) THEN RETURN; END IF;
  RETURN QUERY
  WITH next AS (
    SELECT o.id FROM ibeseech.rt_outbox o
    WHERE o.environment=env AND o.published_at IS NULL AND NOT o.quarantined
      AND o.ready_at<=n AND (o.claim_until IS NULL OR o.claim_until<=n)
      AND NOT EXISTS(SELECT FROM ibeseech.rt_outbox p
        WHERE (p.environment,p.account_id,p.scope)=(o.environment,o.account_id,o.scope)
          AND p.revision<o.revision AND p.published_at IS NULL)
    ORDER BY o.ready_at,o.id LIMIT 32 FOR UPDATE OF o SKIP LOCKED
  )
  UPDATE ibeseech.rt_outbox o SET claim_id=CASE WHEN o.attempts>=12 THEN NULL ELSE fence END,
    claim_until=CASE WHEN o.attempts>=12 THEN NULL ELSE n+interval '15 seconds' END,
    quarantined=(o.attempts>=12),attempts=least(o.attempts+1,12)
  FROM next WHERE o.id=next.id AND o.environment=env
  RETURNING CASE WHEN o.quarantined THEN NULL ELSE o.id END;
END
$$;

CREATE FUNCTION ibeseech.rt_finish(env text, fence uuid, ids uuid[], success boolean)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE changed integer; n timestamptz := clock_timestamp();
BEGIN
  IF cardinality(ids) NOT BETWEEN 1 AND 32 OR success IS NULL THEN RETURN 0; END IF;
  WITH locked AS MATERIALIZED (
    SELECT o.id FROM ibeseech.rt_outbox o
    WHERE o.environment=env AND o.id=ANY(ids) AND o.claim_id=fence
    ORDER BY o.id FOR UPDATE SKIP LOCKED
  ), settled AS (
    UPDATE ibeseech.rt_outbox o SET
      published_at=CASE WHEN success THEN clock_timestamp() END,
      ready_at=CASE WHEN success THEN o.ready_at ELSE n+make_interval(secs=>least(60,power(2,o.attempts))*(0.5+random()*0.5)) END,
      quarantined=NOT success AND o.attempts>=12,claim_id=NULL,claim_until=NULL
    FROM locked l WHERE o.id=l.id AND o.claim_id=fence AND o.claim_until>clock_timestamp()
    RETURNING o.account_id,o.revision
  ), advanced AS (
    UPDATE ibeseech.rt_stream h SET published=greatest(h.published,p.revision)
    FROM (SELECT z.account_id,max(z.revision) AS revision FROM settled z GROUP BY z.account_id) p
    WHERE success AND h.environment=env AND h.account_id=p.account_id
    RETURNING h.account_id
  )
  SELECT count(*)::integer INTO changed FROM settled;
  RETURN changed;
END
$$;

CREATE FUNCTION ibeseech.rt_sweep(env text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE n timestamptz := clock_timestamp();
BEGIN
  IF env NOT IN ('local','development') THEN RETURN; END IF;
  DELETE FROM ibeseech.rt_outbox WHERE id IN(
    SELECT id FROM ibeseech.rt_outbox WHERE environment=env AND published_at<n-interval '24 hours'
    ORDER BY published_at LIMIT 128 FOR UPDATE SKIP LOCKED);
  DELETE FROM ibeseech.rt_dirty WHERE ctid IN(
    SELECT ctid FROM ibeseech.rt_dirty WHERE environment=env AND expires_at<=n
    ORDER BY expires_at LIMIT 128 FOR UPDATE SKIP LOCKED);
  DELETE FROM ibeseech.rt_connection WHERE session_id IN(
    SELECT c.session_id FROM ibeseech.rt_connection c
    WHERE c.environment=env AND c.reset_at<=n AND c.lease_until<=n
    ORDER BY c.reset_at LIMIT 128 FOR UPDATE SKIP LOCKED);
END
$$;

-- Client handles and checkpoints originate in server memory. Only approved
-- empty projections, opaque IDs and ordering metadata cross this boundary.
CREATE FUNCTION ibeseech.rt_scan(env text, peers jsonb)
RETURNS TABLE(fence uuid, lease bigint, hints jsonb, overflow uuid, published text, events jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE n timestamptz := clock_timestamp();
BEGIN
  IF env NOT IN ('local','development') OR jsonb_typeof(peers)<>'array'
    OR jsonb_array_length(peers)>24 THEN RETURN; END IF;
  RETURN QUERY
  WITH locked AS MATERIALIZED (
    SELECT p.*,c.lease_until FROM jsonb_to_recordset(peers) AS p(sid uuid,aid uuid,digest text,generation uuid,after_revision bigint)
    JOIN ibeseech.rt_connection c ON c.session_id=p.sid AND c.generation=p.generation
    WHERE c.environment=env AND c.lease_until>clock_timestamp()
    FOR UPDATE OF c SKIP LOCKED
  ), actors AS MATERIALIZED (
    SELECT p.*,ibeseech.rt_actor(p.sid,p.aid,p.digest,env) AS deadline FROM locked p
  ), valid AS MATERIALIZED (
    SELECT a.* FROM actors a WHERE a.lease_until>clock_timestamp() AND a.deadline>clock_timestamp()
  ), renewed AS (
    UPDATE ibeseech.rt_connection c SET lease_until=least(a.deadline,clock_timestamp()+interval '15 seconds')
    FROM valid a WHERE c.session_id=a.sid AND c.generation=a.generation
      AND c.lease_until>clock_timestamp() AND a.deadline>clock_timestamp()
      AND c.lease_until<=clock_timestamp()+interval '5 seconds'
    RETURNING c.generation,c.lease_until
  ), grants AS (
    SELECT a.generation,least(coalesce(r.lease_until,a.lease_until),a.deadline) AS lease_until,
      a.aid,a.after_revision FROM valid a LEFT JOIN renewed r USING(generation)
    WHERE coalesce(r.lease_until,a.lease_until)>clock_timestamp() AND a.deadline>clock_timestamp()
  )
  SELECT r.generation,floor(extract(epoch FROM r.lease_until)*1000)::bigint,
    coalesce((SELECT jsonb_agg(jsonb_build_object('scope',d.scope,'epoch',d.epoch,'revision',d.revision::text))
      FROM ibeseech.rt_dirty d WHERE d.environment=env AND d.account_id=r.aid AND d.due_at<=n AND d.expires_at>n),'[]'),
    (SELECT x.epoch FROM ibeseech.rt_dirty_overflow x WHERE x.environment=env AND x.expires_at>n),
    coalesce((SELECT h.published::text FROM ibeseech.rt_stream h WHERE h.environment=env AND h.account_id=r.aid),'0'),
    coalesce((SELECT jsonb_agg(e ORDER BY e.revision::bigint) FROM (
      SELECT o.id AS event_id,o.revision::text,o.created_at FROM ibeseech.rt_outbox o
      WHERE o.environment=env AND o.account_id=r.aid AND o.scope='account'
        AND o.published_at>n-interval '24 hours' AND o.revision>r.after_revision
      ORDER BY o.revision LIMIT 4
    ) e),'[]')
  FROM grants r;
END
$$;

CREATE FUNCTION ibeseech.rt_replay(env text, sid uuid, aid uuid, digest text, generation uuid, topic text, after_rev bigint)
RETURNS TABLE(event_id uuid, revision text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT o.id,o.revision::text,o.created_at FROM ibeseech.rt_outbox o
  WHERE o.environment=env AND o.account_id=aid AND o.scope=topic
    AND o.published_at>statement_timestamp()-interval '24 hours' AND o.revision>after_rev
    AND ibeseech.rt_actor(sid,aid,digest,env)>statement_timestamp()
    AND EXISTS(SELECT FROM ibeseech.rt_connection c WHERE c.session_id=sid
      AND c.generation=rt_replay.generation AND c.lease_until>statement_timestamp())
  ORDER BY o.revision LIMIT 32
$$;

-- Both candidate and previous REST binaries use the same session table.
-- Rotation or revocation atomically retires the old socket generation.
CREATE FUNCTION ibeseech.rt_fence_session_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
  UPDATE ibeseech.rt_connection SET generation=NULL,lease_until=clock_timestamp()
    WHERE session_id=NEW.id AND generation IS NOT NULL;
  RETURN NULL;
END
$$;
CREATE TRIGGER rt_fence_session_change
  AFTER UPDATE OF state,access_digest ON ibeseech.account_sessions FOR EACH ROW
  WHEN (OLD.state IS DISTINCT FROM NEW.state OR OLD.access_digest IS DISTINCT FROM NEW.access_digest)
  EXECUTE FUNCTION ibeseech.rt_fence_session_change();
REVOKE ALL ON FUNCTION ibeseech.rt_fence_session_change() FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;

REVOKE ALL ON FUNCTION ibeseech.rt_actor(uuid,uuid,text,text) FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;
REVOKE ALL ON FUNCTION ibeseech.rt_connect(uuid,uuid,text,text,uuid),
  ibeseech.rt_disconnect(uuid,uuid),ibeseech.rt_admit(text,uuid,text,uuid,bigint),
  ibeseech.rt_mark_dirty(text,uuid,text),ibeseech.rt_claim(text,uuid),
  ibeseech.rt_finish(text,uuid,uuid[],boolean),ibeseech.rt_sweep(text),
  ibeseech.rt_scan(text,jsonb),ibeseech.rt_replay(text,uuid,uuid,text,uuid,text,bigint)
  FROM PUBLIC,ibeseech_runtime,ibeseech_staff_runtime;
GRANT EXECUTE ON FUNCTION ibeseech.rt_connect(uuid,uuid,text,text,uuid),
  ibeseech.rt_disconnect(uuid,uuid),ibeseech.rt_admit(text,uuid,text,uuid,bigint),
  ibeseech.rt_mark_dirty(text,uuid,text),ibeseech.rt_claim(text,uuid),
  ibeseech.rt_finish(text,uuid,uuid[],boolean),ibeseech.rt_sweep(text),
  ibeseech.rt_scan(text,jsonb),ibeseech.rt_replay(text,uuid,uuid,text,uuid,text,bigint)
  TO ibeseech_runtime;

COMMIT;
