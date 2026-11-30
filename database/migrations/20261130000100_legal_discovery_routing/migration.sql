BEGIN;

-- A current required-policy pointer is the only publication authority.
-- No draft is seeded and no table grants or RLS policies change.
CREATE FUNCTION ibeseech.registration_legal_requirements(
  request_environment text, environment_maximum bigint, locale text
) RETURNS TABLE (
  policy_key text, reference_id uuid, version text, language text, digest text, kind text
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH selected AS (
    SELECT r.policy_key, p.id, p.version, p.language, p.digest, p.kind::text
    FROM ibeseech.admission_policy a
    JOIN ibeseech.required_legal_policies r
      ON r.policy_key = ANY(a.required_policy_keys) AND r.language = locale
    JOIN ibeseech.legal_policy_references p ON p.id = r.reference_id
    WHERE a.id AND a.environment = request_environment
      AND ibeseech.registration_policy_open(request_environment, environment_maximum)
  )
  SELECT * FROM selected
  WHERE (SELECT count(*) FROM selected) =
    (SELECT cardinality(a.required_policy_keys) FROM ibeseech.admission_policy a WHERE a.id)
  ORDER BY 1
$$;

-- Resolve only a linked, admitted principal. Suspended, banned, inactive or
-- actively restricted principals cannot receive or refresh routing credentials.
CREATE FUNCTION ibeseech.password_account_routing(
  request_environment text, request_issuer text, request_subject text
) RETURNS TABLE (account_id uuid, routing text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT a.id, CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM unnest(p.required_policy_keys) k(policy_key)
      WHERE NOT EXISTS (
        SELECT 1 FROM ibeseech.legal_receipts lr
        JOIN ibeseech.required_legal_policies r ON r.reference_id = lr.reference_id
        WHERE lr.account_id = a.id AND r.policy_key = k.policy_key
      )
    ) THEN CASE
      WHEN a.onboarding_completed_at IS NULL OR a.onboarding_completed_at > statement_timestamp() THEN 'onboarding_required'
      WHEN NOT a.eligible THEN 'ineligible'
      ELSE 'member_eligible'
    END
    ELSE 'legal_required'
  END
  FROM ibeseech.provider_identities i
  JOIN ibeseech.accounts a ON a.id = i.account_id
  JOIN ibeseech.admission_policy p ON p.id AND p.environment = request_environment
  WHERE i.issuer = request_issuer AND i.subject = request_subject AND a.lifecycle = 'ACTIVE'
    AND cardinality(p.required_policy_keys) > 0
    AND EXISTS (
      SELECT 1 FROM ibeseech.required_legal_policies r
      WHERE r.policy_key = ANY(p.required_policy_keys)
      GROUP BY r.language HAVING count(*) = cardinality(p.required_policy_keys)
    )
    AND NOT EXISTS (
      SELECT 1 FROM ibeseech.account_restrictions r
      WHERE r.account_id = a.id AND r.starts_at <= statement_timestamp()
        AND (r.ends_at IS NULL OR r.ends_at > statement_timestamp())
    )
$$;

REVOKE ALL ON FUNCTION ibeseech.registration_legal_requirements(text, bigint, text),
  ibeseech.password_account_routing(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ibeseech.registration_legal_requirements(text, bigint, text),
  ibeseech.password_account_routing(text, text, text) TO ibeseech_runtime;

COMMIT;
