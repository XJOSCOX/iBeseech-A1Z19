# Media Storage Architecture

D213 selects Supabase Storage initially for P6 profile media. Other media domains and future storage choices retain their own decisions, including the prior R2 preference subject to residency and evidence custody validation. Split private buckets or equivalent isolation by purpose, environment and credential. Public brand assets are vetted immutable CDN content. Profile media and authorized chat photos have separate private paths with recipient authorization. Verification selfies/videos, government ID and moderation evidence remain on separate restricted paths inaccessible to public asset/media routing. Prefer approved provider custody where legally and operationally suitable, referencing a limited provider ID. Store no unnecessary original evidence.

All uploads begin with a bounded authenticated intent linked to owner, target class, content constraints and deadline. Issue short-lived object-specific write access to quarantine. Validate actual bytes, file signature, type, dimensions, frame/duration and proposed size limits before promotion. Scan untrusted content in isolation, strip EXIF/GPS, transcode safe previews, generate thumbnails, reconcile orphan uploads, and use idempotent content moderation and retry. Exact verification-evidence sizes, verification duration and acceptance alternatives remain OD-020 and phase contracts. Only staff with case scope can read sensitive evidence with recent authentication and audited retrieval.

Use TLS and provider encryption plus application-managed encryption for approved sensitive originals where needed. No predictable ownership keys surfaced. Signed reads for lower-risk content require short expiry and private cache rules. Presigned bearer URLs remain usable until expiry unless object access is removed; for immediate blocking/revocation and sensitive evidence use online reauthorized proxy reads. No signed URLs in telemetry. Provider location hints alone do not establish residency. Validate jurisdictional controls, fetch/caching path and processor terms. Delete derived objects and originals when authorized; protect legal holds and backup expiration with documented restore reconciliation. Export object inventory, checksums and metadata through the approved adapter, verify reads to a new approved store, then cut over and expire old data. [R2 data location](https://developers.cloudflare.com/r2/reference/data-location/) · [R2 presigning](https://developers.cloudflare.com/r2/api/s3/presigned-urls/).

## P6 profile media

Use a centralized provider-independent media adapter with private Supabase Storage as the initial implementation. Keep photo and video limits centrally configurable and enforce them server-side.

| Asset | Count | Original upload maximum | Processed target |
| --- | --- | --- | --- |
| Profile photo | Two to ten | 15 MB per photo | 200–500 KB per photo |
| Optional profile video | Zero or one | 25 MB | 5–10 seconds, 720p and 2–3 MB |

Collect profile media in the final onboarding stage. Automatically compress uploads and remove GPS and unnecessary metadata. Enforce ownership, byte-level validation, private quarantine, access controls, moderation, revocation and authorized deletion for originals and derivative media. The optional profile video does not replace Level 1 photo and live video verification. D213 grants planning scope only. Hosted storage provisioning and purchases require separate authorization.
