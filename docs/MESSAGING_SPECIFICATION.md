# Messaging Specification

Android Chats contains mutual matches, regular chats, search and archive. Temporary Hot Match chats remain under Events and retain D026 messaging rules. Authenticated accounts must satisfy the applicable requirements when opening a new ordinary dating communication context. Preserve applicable restricted-account access and privacy-safe notifications. [Navigation](APPLICATION_NAVIGATION.md) · [Notification Specification](NOTIFICATION_SPECIFICATION.md).

New ordinary dating communication contexts require the applicable dating eligibility checks, including mandatory Level 1 Photo Verified. Under D276 ordinary verification changes alone preserve existing authorized matches and conversations. Free controls can restrict communication to Identity Verified members. Level 2 is otherwise optional by default. Staff access to private messages remains case-scoped and audited. [Verification Review Specification](VERIFICATION_REVIEW_SPECIFICATION.md).

Market settings independently control messaging availability. Localize the interface. Platinum automatic translation still requires provider, privacy and financial validation. D026 temporary chat and regular messaging entitlements retain their distinct rules. [Market Activation Specification](MARKET_ACTIVATION_SPECIFICATION.md) · [Localization Specification](LOCALIZATION_SPECIFICATION.md).

Temporary Hot Match chat permits text, emoji, reactions, replies, approved edits and deletes, typing, delivery status, optional starters and authorized profile viewing. Photos, GIFs, voice messages and voice/video calls are excluded. Recipient consent gates Gold/Platinum read receipts and privacy and cost validation gates Platinum translation. Regular messaging entitlements apply after successful matching and conversation transfer. [Hot Match specification](HOT_MATCH_SPECIFICATION.md).

Status: P0.3 product requirements owner-approved; privacy, cost and retention implementation remain open.

All tiers have unlimited authorized text messaging, subject to abuse-prevention limits, for active matches and authorized event pairs. In regular match conversations all tiers get emoji/GIF, consent-controlled photos, reactions, replies, edits/deletes, typing, delivery status, conversation starters/search, archive/mute, unmatch, block and report. Pinned conversations: Free 3, Gold 10, Platinum unlimited subject to abuse limits. Gold/Platinum read receipts require recipient consent, which can be disabled. Platinum automatic translation requires privacy and cost validation before activation.

Maximum message length 5,000 characters; edit within 15 minutes; delete for everyone within 24 hours; delete for self anytime. Incoming photos and first impressions require recipient permission. Unsolicited explicit content is prohibited. Unmatch immediately revokes communication; block revokes discovery and communication. Authorize every send/read/subscription and preserve authorized report evidence under a future approved retention policy. Rate limits, idempotent client message IDs, delivery ordering and reconnect remain P2 engineering work. No voice messages/calls, video calls, live streaming, group chats, screen sharing, virtual gifts or disappearing messages at launch. Hot Match requires both members' introduction acceptance before private text; successful history transfers to normal messaging, while unsuccessful chats become participant-inaccessible at pairing end.

## D276 ordinary verification changes

P10 preserves authorized conversations and their history after ordinary expiration, revocation, renewal or reinstatement. Continue to check blocks, unmatch, restrictions, consent and separately applied communication preferences. Existing conversations grant no bypass to start a new interaction or obtain fresh Discovery access. Preserve authorized reporting and safety evidence. [P8.1-T001 contract](P8_1_VERIFICATION_PRIVACY_CONTRACT.md)

## D347 P10 storage evaluation

Evaluate a provider-independent hot/cold boundary with durable active messages and encrypted, indexed Cloudflare R2 segments, plus authorized messaging media and backup storage. PostgreSQL remains authoritative for structured data. Existing profile and verification media remain in Supabase Storage. [P10 storage architecture task](Tasks/Backlog/P10-STORAGE.md)
