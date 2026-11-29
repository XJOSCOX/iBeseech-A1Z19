# P0.3 Membership and Product Approval Record

Historical P0.3 verification wording below records the earlier decision. D038 supersedes its three-level model. Contact confirmation is registration security, free Photo Verified is mandatory public Level 1, and free Identity Verified is optional public Level 2 by default. [Verification Review Specification](VERIFICATION_REVIEW_SPECIFICATION.md).

This preserves the P0.3 approval snapshot. D026 refines the earlier Hot Match policy, including local-clock scheduling and temporary chat features. [Current event approval record](P0_DATING_PROGRAM_APPROVAL_RECORD.md).

Status: Owner-approved product policy, 2026-11-29. This record is authoritative for P0.3 decisions. It does not approve P0 overall, application work, payments, infrastructure or real-user activation. Implementation details listed as open require later approval.

## P0.3.1 Membership and pricing — owner-approved

Exactly Free $0, Gold $5.99/month and Platinum $9.99/month. Monthly subscriptions only; no weekly, quarterly, six-month or annual subscriptions. Maximum monthly membership price $9.99. No advertisements on any tier, permanently. No virtual currency or individually purchased benefits at launch. Regional prices, taxes, refunds, cancellation, renewal and payment-processing policy remain open.

## P0.3.2 Discovery and matching — owner-approved

| Feature | Free | Gold | Platinum |
|---|---:|---:|---:|
| Daily likes | 50 | Unlimited* | Unlimited* |
| Daily rewinds | 3 | Unlimited* | Unlimited* |
| Weekly Super Likes | 1 | 3 | 7 |
| Weekly first impressions | 1 | 5 | 10 |
| Monthly boosts | 0 | 2 | 4 |
| Daily curated recommendations | 5 | 10 | 20 |
| Mutual matches | Unlimited* | Unlimited* | Unlimited* |
| View incoming likes | No | Yes | Yes |
| View outgoing likes | Yes | Yes | Yes |
| Priority likes | No | No | Yes |
| Swipe, browse, photo likes, prompt likes, local discovery, compatibility matching | Yes | Yes | Yes |
| Worldwide discovery; change discovery location | No | Yes | Yes |
| Multiple discovery locations | No | No | Yes |
| Advanced compatibility insights | No | No | Yes |

*Unlimited is subject to abuse-prevention limits. Free members can receive likes and form mutual matches without purchasing incoming-list access. Mutual mandatory preferences and blocks must be respected; subscription status does not affect Hot Match pairing.

## P0.3.3 Profiles and preferences — owner-approved

All tiers: nine photos, five prompts, biography, interests/hobbies, personality questionnaire, relationship intentions/structure, lifestyle, education/occupation, languages, profile preview, completion indicator, smart photo ordering and individual optional-field visibility. Gold gets basic profile performance insights; Platinum gets advanced insights. Paid membership badges are optional and hidden unless displayed by the member.

Free filters: age, distance, gender preferences, relationship intentions/structure, has/wants children, religion, languages, verified only, smoking, drinking, cannabis, biography requirement and minimum photo count. Gold and Platinum add height, education, occupation, fitness, pets, diet, zodiac, love language, communication style, interests, personality type and recently active. Platinum adds minimum compatibility score and advanced preference weighting. Saved filter configurations: Free 0, Gold 3, Platinum 10. All tiers may mark available preferences mandatory or flexible; mandatory preferences are never silently overridden.

## P0.3.4 Messaging — owner-approved

All tiers get unlimited authorized text messaging*, emoji/GIFs, consent-controlled photos, reactions, replies, edits/deletions, typing, delivery status, conversation starters/search, archive/mute, unmatch, block and report. Pinned conversations: Free 3, Gold 10, Platinum unlimited*. Gold/Platinum read receipts require recipient consent. Platinum translation is approved as a feature subject to privacy and cost validation before activation. *Abuse-prevention limits apply.

Maximum message length 5,000 characters; edit within 15 minutes; delete for everyone within 24 hours; delete for self anytime. Incoming photos and first impressions require recipient permission; recipients can disable read receipts. Unsolicited explicit content is prohibited. Unmatch immediately stops communication; block stops discovery and communication. Authorized report evidence follows the future approved retention policy. No voice messages/calls, video calls, live streaming, group chats, screen sharing, virtual gifts or disappearing messages at launch.

## P0.3.5 Privacy and visibility — owner-approved

All privacy protections are free. Six visibility modes: Standard, Incognito, Verified only, Matches only, Event only and Paused. Verified-only protection can combine with other modes. Member controls cover online/last-active status, approximate distance/city, occupation/education, optional profile data, membership badge, incoming first impressions/photos, read receipts, contact blocking, verified-only communication, connected devices/sessions, export, deactivation and deletion.

Protected rules: no precise location exposure, public indexing of dating profiles, sale of sensitive personal/dating data, bypassing blocks or mandatory preferences, unauthorized staff chat access, membership-status disclosure without permission, unnecessary address-book access, AI training on private messages without explicit informed consent, continuous or mandatory background location tracking, or home/work address collection for dating profiles. Privacy-preserving contact matching, approximate-location safeguards and retention/deletion workflows need later specification.

## P0.3.6 Verification and safety — owner-approved

Minimum age 18. Level 1: required email and phone verification at registration. Level 2: live-selfie photo comparison and liveness. Level 3: government ID and identity checks. Adult eligibility and Level 2 photo verification are mandatory before discovery, likes, matches, messaging or dating events. ID verification is optional unless age assurance, fraud prevention or law requires it. Verification and essential safety are free.

Provide passkeys, authenticator MFA, recovery codes, recovery, login history, device management, session revocation, suspicious-login alerts, profile/photo/message/event reporting, blocks, scam/impersonation detection, suspicious-link warnings, harassment detection, explicit-image protection, Safety Center, dating guidance, report status and verification/moderation appeals. No paid priority for verification or safety enforcement. Badges must accurately describe verification without implying background clearance or guaranteed safety. Support warnings, restrictions, temporary suspensions, emergency restrictions and permanent bans. Automated detection assists; high-impact enforcement requires appropriate human review. Staff MFA, least privilege and administrative audit are required. No real-user dating before mandatory safety, privacy and legal controls operate. Verification provider, age-assurance method, evidence retention and staffing remain open.

## P0.3.7 Dating programs and Hot Match — owner-approved

Hot Match is the only interactive dating program authorized for initial launch. Later, disabled until approved phases: Blind Chemistry, Speed Connect, Perfect Match, Double Date and Shared Passions for all tiers; Love Without Borders for Gold and Platinum. No extra participation charge or paid matchmaking priority.

Hot Match has three independent regional-local eight-hour sessions: Friday 6 PM–Saturday 2 AM, Saturday 6 PM–Sunday 2 AM, Sunday 6 PM–Monday 2 AM; 24 scheduled hours per weekend. Free for all tiers; photo-verified adults in good standing. Voluntary entry/exit, optional reservation, entry anytime while active, one partner at a time, one successful match per session, unlimited unsuccessful pairings subject to abuse controls, and no forced conversation duration while active. Both independently accept an introduction before private text. Match decisions are private until mutual; pending decisions may be withdrawn. Mutual confirmation creates one regular match, transfers the successful conversation and automatically exits both. No same-session reentry after success even after unmatch; later sessions remain available. Reentry after unsuccessful pairing or voluntary exit is allowed. Never pair existing matches or same-session previously skipped participants. Respect mutual mandatory preferences, blocks, verification and restrictions. Pairing considers compatibility, preferences, geography and waiting time, never subscription status.

Declines/skips return eligible available participants to queue; voluntary exit may return the remaining participant. Reconnect window 120 seconds. Prompt after five minutes' inactivity, then end pairing after 60 more seconds without response. Report/block ends interaction immediately, with authorized evidence retained for reports and no future pairing after block. Simultaneous confirmations create one match; match/skip/block/exit races resolve atomically, and a committed block/exit prevents a later match. On session expiry without mutual match, end temporary chat; on cancellation notify participants and close safely; on suspension remove participant immediately. With no candidate, wait or leave. Unmatched chats become participant-inaccessible after pairing, subject to retention/report policy. P2 must specify state transitions, uniqueness, idempotency, daylight-saving and failure recovery in the reusable regional event engine.

## P0.3.8 Entitlements and founder controls — owner-approved

Daily likes/rewinds/curated recommendations reset at midnight; weekly Super Likes/first impressions Monday at midnight; monthly boosts on subscription renewal. Daily/weekly resets use the registered account time zone with anti-manipulation rules. No rollover. Photos, prompts, pins and saved filters are capacities. Paid access begins after verified payment; Gold-to-Platinum upgrades are immediate where provider-supported; downgrades at billing-period end; cancellation stops future renewals; failed renewal follows authorized provider grace; refunds/revocations follow verified provider status. Upgrades add allowances without resetting consumption; duplicate grants are prevented. Downgrades preserve matches, chats, profiles, verification and privacy settings, restrict premium features, preserve excess pins while forbidding new ones until within allowance, and preserve but deactivate excess saved filters. Entitlements are server-enforced with atomic shared counters, payment verification, replay protection and abuse limits. Provide a transparent usage dashboard.

Authorized founder configuration is versioned, validated and audited for allocations, limits, resets, boost duration, pricing within approved constraints, promotional access, activation, event schedules/time zones/duration/capacity/registration, inactivity/reconnection, monitoring, cancellation and announcements. Configuration cannot override three tiers, Free availability, monthly only, $9.99 ceiling, no ads, free safety/privacy/messaging/Hot Match, no paid event priority, mutual consent, voluntary exit, adult eligibility, blocks, authorization or audit integrity. The confirmed USD prices cannot change through configuration without a new owner decision. Existing subscription commitments must be respected; secrets stay outside the panel. Payment-provider capabilities and legal policies remain open.
