# P4 Android Authentication

[P4-T004](Tasks/In%20Progress/P4-T004.md) was authorized under D175 after D174 closed T003A. This is scoped to the existing Development debug application. The hosted Development API remains at bcaa8caad1a2a4de5d8a200d3cac737b25bc1ed2. Hosted authentication and registration remain gated.

## Entry and availability

Welcome completion remains installation-local. After completion, Login retrieves effective availability from `GET /auth/availability` on the configured Development origin. All five required flags must be JSON booleans. Email appears only when implemented and reported available. Facebook, Google and phone cannot appear through configuration alone while their flows are unimplemented. Failed retrieval hides every method. Loading, no methods, timeout, invalid responses and retry retain the notice, legal links, appearance, language and help. There is no background polling. The older Gradle and process display controls were removed.

Email entry checks format, supports keyboard and autofill, and sends only the address in `POST /auth/email`. The server provides one privacy-preserving continuation. It does not signal account existence. Password sign-in remains available when the continuation offers it, including when registration is closed. The password form sends the original password unchanged. Password inputs remain in ephemeral Compose state outside the navigation and saved-state bundles. The same page frame, typography, spacing, keyboard insets and Back control are shared with the accepted entry screens.

## Registration and legal evidence

The registration choice and password creation screen can be reached when a synthetic continuation reports registration available. The form uses exact confirmation, eight Unicode code points, uppercase, lowercase, a number, a symbol and a 72 UTF-8 byte limit. Visible textual indicators report each requirement. The client has no source for the server’s current approved policy references, versions, exact digests, display content, language or receipt kinds. Bundled drafts and Welcome completion cannot supply legal evidence. Submission stays blocked, so there is no registration POST or locally created account. The neutral 202 receipt, capacity and conflict handling, stable operation-ID retry and approved-policy acceptance remain dependencies of the gated submission integration.

The future flow must bind a securely generated UUID to a registration intent, serialize submission, and reuse that identifier only for appropriate retries of the same intent. A 202 response acknowledges receipt without proving admission or creating a session. Existing sign-in remains independent from registration capacity. [Legal integration](LEGAL_DOCUMENT_INTEGRATION.md) · [Backend contract](P4_CONFIGURABLE_REGISTRATION_AND_DURABLE_SESSIONS.md#api-contract-and-privacy).

## Sessions and transport

Android uses the canonical Development API origin through the existing timeout, HTTPS, request-origin, response-size and retry protections. The authentication client does not log request data or credentials, fetch alternate origins or follow redirects. A verified response from `POST /auth/session/restore` must match the issued session and be active before Android navigates to its verified-session placeholder. The backend applies current eligibility before returning active. Its neutral denial cannot safely distinguish admission, policy, onboarding or restriction states. No member feature or preview uses the placeholder as authorization. A richer decision contract requires separate approval.

The session repository stores an environment-bound encrypted record in app-private no-backup storage. A non-exportable Android Keystore AES-256 key and randomized GCM authenticate the record against its environment namespace. Atomic replacement updates access and refresh credentials together. A corrupt file or missing key fails safely. Android keeps existing manifest backup and data extraction protections. Restoration and rotations are serialized in the app process. An expired access token permits a single rotation attempt during restoration. The client validates the returned session and rejects unchanged credentials. Ambiguous refresh clears old local custody so the client cannot keep retrying a potentially spent token. The backend remains authoritative for the D166 15-minute access, 30-day idle and 90-day absolute limits.

Sign-out discards local credentials before contacting the backend. Account-wide sign-out prompts for confirmation. A failed remote acknowledgment is shown as unconfirmed, and old local credentials cannot restore access. Sign-out does not clear Welcome, language or appearance. The dashboard remains a Development preview with separate navigation and no authenticated state.

## Owner visual review and P4 handoff

Open the existing Android project in Android Studio with the established JBR and choose `developmentDebug`. Check Welcome, layout, policy links, language, appearance, logo, footer and the restricted Login state. The hosted candidate currently has no authentication routes. To inspect email and password screens, run the synthetic Android instrumentation cases on the authorized emulator from Android Studio. The test runner injects synthetic replies into the test process and bypasses persistent application credential storage. The Keystore test uses a separate disposable alias. Do not submit actual credentials as part of visual review.

T004 awaits independent review, owner visual testing and explicit acceptance. A discovery contract for approved policies and any richer eligibility response require separate authorization. T005 remains unregistered. No migration, activation, Android Production variant or hosted deployment is authorized here.
