param([switch]$AdmissionOnly, [switch]$IncludeRestrictedPassword)

$ErrorActionPreference = 'Stop'
$fixtureName = 'ibeseech-p4-t002-' + [guid]::NewGuid().ToString('N').Substring(0, 12)
$fixtureAdmin = [guid]::NewGuid().ToString('N')
$fixtureId = docker run --pull never --rm --name $fixtureName --label ibeseech.task=P4-T002 -p '127.0.0.1::5432' -e "POSTGRES_PASSWORD=$fixtureAdmin" -d postgres:17-alpine
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$testExit = 1
Push-Location (Join-Path $PSScriptRoot '../..')
try {
    $deadline = [DateTime]::UtcNow.AddSeconds(45)
    do {
        docker exec $fixtureId pg_isready -h 127.0.0.1 -U postgres *> $null
        if ($LASTEXITCODE -eq 0) { break }
        Start-Sleep -Milliseconds 500
    } while ([DateTime]::UtcNow -lt $deadline)
    if ($LASTEXITCODE -ne 0) { throw 'Disposable PostgreSQL did not become ready.' }

    @'
CREATE ROLE ibeseech_migrator NOLOGIN NOINHERIT CONNECTION LIMIT 2;
CREATE ROLE ibeseech_runtime LOGIN NOINHERIT CONNECTION LIMIT 4 PASSWORD 'isolated_test_only';
CREATE ROLE fixture_public NOLOGIN;
CREATE DATABASE ibeseech_p4_t002;
COMMENT ON DATABASE ibeseech_p4_t002 IS 'disposable P4-T002 only';
CREATE SCHEMA ibeseech AUTHORIZATION ibeseech_migrator;
REVOKE ALL ON SCHEMA ibeseech FROM PUBLIC;
GRANT USAGE ON SCHEMA ibeseech TO ibeseech_runtime;
ALTER ROLE ibeseech_runtime IN DATABASE postgres SET search_path TO pg_catalog, ibeseech, pg_temp;
'@ | docker exec -i $fixtureId psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -q
    if ($LASTEXITCODE -ne 0) { throw 'Disposable roles or databases could not be initialized.' }

    @'
CREATE SCHEMA ibeseech AUTHORIZATION ibeseech_migrator;
REVOKE ALL ON SCHEMA ibeseech FROM PUBLIC;
GRANT USAGE ON SCHEMA ibeseech TO ibeseech_runtime;
'@ | docker exec -i $fixtureId psql -X -U postgres -d ibeseech_p4_t002 -v ON_ERROR_STOP=1 -q
    if ($LASTEXITCODE -ne 0) { throw 'Disposable application schema could not be initialized.' }

    if ($IncludeRestrictedPassword) {
        @'
CREATE DATABASE ibeseech_p4_t003;
COMMENT ON DATABASE ibeseech_p4_t003 IS 'disposable P4-T003 only';
'@ | docker exec -i $fixtureId psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -q
        if ($LASTEXITCODE -ne 0) { throw 'Disposable password database could not be initialized.' }
        @'
CREATE SCHEMA ibeseech AUTHORIZATION ibeseech_migrator;
REVOKE ALL ON SCHEMA ibeseech FROM PUBLIC;
GRANT USAGE ON SCHEMA ibeseech TO ibeseech_runtime;
'@ | docker exec -i $fixtureId psql -X -U postgres -d ibeseech_p4_t003 -v ON_ERROR_STOP=1 -q
        if ($LASTEXITCODE -ne 0) { throw 'Disposable password application schema could not be initialized.' }
    }

    $mapping = docker port $fixtureId 5432/tcp
    if ($LASTEXITCODE -ne 0 -or $mapping -notmatch '^127[.]0[.]0[.]1:([0-9]+)$') {
        throw 'Unexpected fixture binding.'
    }
    $env:IBESEECH_P4_T002_FIXTURE_PORT = $Matches[1]
    $env:IBESEECH_LOCAL_PG_FIXTURE_PORT = $Matches[1]
    $env:IBESEECH_P4_T002_FIXTURE_ADMIN = $fixtureAdmin
    if ($IncludeRestrictedPassword) { $env:IBESEECH_P4_T003_FIXTURE_PORT = $Matches[1] }
    docker exec $fixtureId postgres --version
    if ($LASTEXITCODE -ne 0) { throw 'Could not read fixture version.' }

    if ($AdmissionOnly) {
        npm.cmd run build --workspace @ibeseech/configuration
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        npm.cmd run build --workspace @ibeseech/database
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        node --test database/tests/account-admission.test.mjs
    } else {
        npm.cmd test
    }
    $testExit = $LASTEXITCODE
    if ($testExit -eq 0) {
        docker exec $fixtureId pg_dump -U postgres -d ibeseech_p4_t002 --schema=ibeseech -Fc -f /tmp/p4-t002.dump
        if ($LASTEXITCODE -ne 0) { throw 'Disposable migration snapshot failed.' }
        docker exec $fixtureId createdb -U postgres ibeseech_p4_t002_restore
        if ($LASTEXITCODE -ne 0) { throw 'Disposable restore target initialization failed.' }
        docker exec $fixtureId pg_restore -U postgres --single-transaction --exit-on-error -d ibeseech_p4_t002_restore /tmp/p4-t002.dump
        if ($LASTEXITCODE -ne 0) { throw 'Disposable snapshot restoration failed.' }
        $restored = docker exec $fixtureId psql -X -At -U postgres -d ibeseech_p4_t002_restore -v ON_ERROR_STOP=1 -c @'
SELECT concat_ws('|',
  (SELECT count(*) FROM ibeseech.accounts),
  (SELECT count(*) FROM ibeseech.provider_identities),
  (SELECT count(*) FROM ibeseech.legal_receipts),
  (SELECT count(*) FROM pg_class WHERE relnamespace='ibeseech'::regnamespace
    AND relkind='r' AND relrowsecurity AND relforcerowsecurity)
);
'@
        if ($LASTEXITCODE -ne 0 -or $restored -ne '10000|2|4|10') {
            throw 'Restored fixture counts or forced RLS differ from the source fixture.'
        }
        Write-Output 'Disposable pg_dump/pg_restore preserved 10000 accounts, 2 identities, 4 receipts and forced RLS on 10 tables.'
    }
} finally {
    Remove-Item Env:IBESEECH_P4_T002_FIXTURE_PORT, Env:IBESEECH_LOCAL_PG_FIXTURE_PORT, Env:IBESEECH_P4_T002_FIXTURE_ADMIN, Env:IBESEECH_P4_T003_FIXTURE_PORT -ErrorAction SilentlyContinue
    Pop-Location
    docker stop $fixtureId | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Disposable fixture cleanup failed.' }
    Write-Output 'Disposable PostgreSQL fixture removed.'
}
exit $testExit
