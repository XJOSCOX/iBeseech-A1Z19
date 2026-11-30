# Legal Document Integration

D137 authorizes the three owner-supplied English drafts for the Android Development preview. D138 separates the installation welcome from versioned legal acceptance. Each policy is version 0.1, content language `en`, status Draft. These documents have no effective date or publication approval.

D188 separately approves these exact bytes, versions and receipt kinds for restricted Development testing. The source bytes and draft labels in ordinary builds remain unchanged. Production publication and qualified legal and linguistic review remain separate. [D188 evidence](P4_T007_DEVELOPMENT_LEGAL_AND_ADMISSION_EVIDENCE.md)

| Policy ID | Authoritative Markdown source | SHA-256 |
|---|---|---|
| `terms-of-service` | [Terms-of-Service.md](legal/Terms-of-Service.md) | `b496321c5e28640c3e46d8a3b90289c0a7fae395b5996ce1d4032db2020df547` |
| `privacy-policy` | [Privacy-Policy.md](legal/Privacy-Policy.md) | `fc32bb2a4f162a51e9b317982268f6e69724df20b254bebc9c0e660ab36517d7` |
| `cookie-policy` | [Cookie-Policy.md](legal/Cookie-Policy.md) | `ce76ae6911041c5a0e3e5b03ce4c504717e44e233ce7d60d9e69f6ae0f4ad194` |

[README-Review-and-Implementation.md](legal/README-Review-and-Implementation.md) is internal review material and excluded by the Android allowlist. The source files were reviewed for repository suitability and preserved byte for byte. Pending legal operator, contact, regional and effective-date details remain part of the drafts. The generated hashes are build-integrity fingerprints and carry no publication or legal acceptance status.

## Packaging and runtime checks

AGP runs the cacheable `generateDevelopmentPolicyAssets` task as part of Development asset merging. It validates the allowlisted inputs, bounded size, UTF-8, first heading and English draft metadata. The task copies original bytes to `assets/policies/{policy-id}-en.md` and writes a deterministic tab-separated index. Each row has the ID, content language, version, draft status, SHA-256 and source title. The internal guide is outside the input allowlist. [AGP generated sources](https://developer.android.com/build/extend-agp).

At runtime the Development loader verifies each known ID, allowed locale and version format, status, hash, UTF-8 and source header. Duplicate registry entries for a policy and language cannot resolve. A missing or invalid required draft keeps the welcome Continue action disabled. Available policies remain readable, and invalid policies show a localized unavailable message. The latest packaged bytes never change the existing welcome preference.

Edit the authoritative Markdown only as authorized, then rebuild `developmentDebug`. Gradle detects input changes and regenerates the packaged copy and hash. A version change follows the source draft metadata. P4 will govern immutable approved versions, effective dates and renewed policy acceptance.

## Viewer and locale fallback

One native Compose viewer handles all three documents. It shows draft version, actual content language, headings, paragraphs, ordered and unordered items, emphasis, tables and dividers. Text scales and wraps, and the Cookie Policy table scrolls horizontally within the vertically scrolling viewer. The Markdown renderer interprets only the supported text syntax. Links, HTML, code and image markup remain inert text, with no execution, WebView or remote resource loading. Viewers can be exited at any point.

The registry looks up the requested language first and then English. Only English policy content currently ships. All eight locales have translated controls and explicit content-language or fallback labels. The interface translations and the policy text remain subject to qualified review. [Entry behavior](ANDROID_ENTRY_EXPERIENCE.md).

## P4 Android registration boundary

The bundled verified files remain drafts for the Welcome and Login reader. Android cannot derive the server’s current approved policy references, language, exact digests or required receipt kinds from these drafts. P4-T004 keeps registration submission closed until a separately authorized discovery and presentation contract can establish that evidence. Installation-level Welcome completion, mandatory account receipts and optional consent remain independent. [Android authentication](P4_ANDROID_AUTHENTICATION.md).

T004A adds an isolated discovery and acceptance path for authoritative exact-language approved bytes. The current packaged assets are still drafts. Registration with those assets remains blocked. [Discovery, receipt binding and future content delivery](P4_LEGAL_DISCOVERY_AND_ELIGIBILITY.md#legal-discovery-and-registration).
