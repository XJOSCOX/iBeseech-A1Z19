# RT.4 isolated owner sign-in and verification

RT.4 remains **In Progress**. The runtime under test is Build 18 and Android at `f375648e64f203d14d1a59ebfa9265f56fe78fc1`. Migration 62 remains local. Its SHA-256 is `eb8d24bfa66a18b2c869dacd34809c917a21f2008ba7783ce01e4b6d06671921`. [Candidate migration inventory](MIGRATIONS_REVIEW.sha256)

## Start the local fixture

Start Docker Desktop. In the Android Studio or VS Code PowerShell terminal for the project, run the commands below. For a later invocation, use a new output folder name and use that same name in the second terminal.

```powershell
Set-Location 'C:/Users/josco/Documents/Projects/iBeseech'
npm run build:api
if ($LASTEXITCODE -ne 0) { throw 'Build 18 compilation failed.' }
$rt4FixturePassword = Read-Host 'Choose a new fixture-only password (16–72 printable ASCII characters, no spaces)' -AsSecureString
try {
    ([System.Net.NetworkCredential]::new('', $rt4FixturePassword)).Password |
        node docs/audits/P8_2_R1_1/collect-schema-and-plans.mjs .tmp/rt4-owner-live --rt-owner-auth
} finally {
    $rt4FixturePassword.Dispose()
    Remove-Variable rt4FixturePassword
}
```

Wait for `Build 18 isolated fixture ready on https://127.0.0.1:38443`. Keep this terminal open. The fixture initializes a disposable PostgreSQL/PostGIS database, applies all 62 local migrations and starts the existing pinned GoTrue image against a separate disposable identity database. It provisions the synthetic accounts below and starts the normal Build 18 authentication and Discovery paths. PostgreSQL and the relays bind to host loopback. Only the public certificate and fixture metadata are written to `owner-auth-ready.json`. The fixture window is 45 minutes from backend readiness. [Supabase Auth signing-key configuration](https://supabase.com/docs/guides/self-hosting/self-hosted-auth-keys)

## Run the isolated Android instrumentation entry

Use the existing API 30 AVD `ibeseech_r23a_30` in Android Studio Device Manager. The commands below use the current serial `emulator-5590`. If it changes, obtain the serial with `adb devices -l` and retain the AVD name guard. In Extended Controls → Location, set the synthetic location to Austin at latitude 30.27 and longitude −97.73. Use a second Android Studio terminal in the same project. The normal Dev launcher uses hosted Development. Run the instrumented entry below to select the isolated HTTPS origin.

```powershell
$rt4Adb = "$env:LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe"
$rt4Serial = 'emulator-5590'
$rt4Avd = (& $rt4Adb -s $rt4Serial emu avd name | Select-Object -First 1).Trim()
if ($rt4Avd -ne 'ibeseech_r23a_30') { throw 'Select the existing isolated Android API 30 AVD.' }
$rt4Ready = Get-Content .tmp/rt4-owner-live/owner-auth-ready.json -Raw | ConvertFrom-Json
if ($rt4Ready.build -ne 18 -or $rt4Ready.localTlsPort -ne 38443) { throw 'Start the local Build 18 fixture first.' }
.\apps\android\gradlew.bat -p apps/android --offline :app:assembleDevelopmentDebug :app:assembleDevelopmentDebugAndroidTest
if ($LASTEXITCODE -ne 0) { throw 'Android fixture build failed.' }
& $rt4Adb -s $rt4Serial reverse tcp:38443 tcp:38443
if ($LASTEXITCODE -ne 0) { throw 'Could not connect the emulator to the local fixture.' }
& $rt4Adb -s $rt4Serial install -r apps/android/app/build/outputs/apk/development/debug/app-development-debug.apk
if ($LASTEXITCODE -ne 0) { throw 'Development Debug installation failed.' }
& $rt4Adb -s $rt4Serial install -r apps/android/app/build/outputs/apk/androidTest/development/debug/app-development-debug-androidTest.apk
if ($LASTEXITCODE -ne 0) { throw 'Instrumentation installation failed.' }
& $rt4Adb -s $rt4Serial shell am instrument -w -r -e class com.ibeseech.app.OwnerDiscoveryAuthenticationTest -e rt4CertificateDer $rt4Ready.certificateDer com.ibeseech.app.dev.test/com.ibeseech.app.SyntheticAuthRunner
```

| Disposable account | Role |
| --- | --- |
| `viewer@rt4.example.invalid` | Completed member in Austin. Sign in with this account first and leave Discover open. |
| `arrival@rt4.example.invalid` | Preconfigured Austin member with onboarding completion withheld for the arrival scenario. |
| `outside@rt4.example.invalid` | Paused comparison member for recipient isolation. |

1. On the emulator, use the normal email and password form. Enter the viewer account and the password chosen in the first terminal directly in Android.
2. Grant foreground location through the native prompt if Android displays it. Wait for Discover. The feed can start empty because the other two fixture accounts are unfinished or paused. The instrumentation status `rt4_owner=isolated-session-established` confirms that normal sign-in established a session.
3. Leave Discover and both terminals running. Tell Codex **“Viewer is signed in and Discover is visible.”** Keep the password and session details private.

After the measurement session, stop the local backend with Ctrl+C and remove the isolated emulator tunnel with `adb -s emulator-5590 reverse --remove tcp:38443`.

## Continuous latency acceptance

Begin timing after owner sign-in. Measure from each authoritative commit to the Compose state that reflects the committed change. Report the change-to-WebSocket, WebSocket-to-REST and REST-to-Compose components separately on a common monotonic timeline with an explicit clock-alignment error bound. Run onboarding completion, entry into range, exit from range, eligibility removal, reconnect recovery and burst invalidations. Capture sample count, p50, p95, p99 and max for every scenario, and label reconnect and deliberate contention separately from healthy connectivity. Check the 1–3 second target against healthy connected samples. Validate resulting member visibility, scoped authorization, convergence and preserved traversal alongside timing.

Continuous samples currently total **0**. Owner sign-in and the instrumentation measurements are pending. Existing SQL, WSS/REST and Android tests cover separate portions of the path. [Prior measurements and accepted limits](REVIEW_FOLLOWUP.md)
