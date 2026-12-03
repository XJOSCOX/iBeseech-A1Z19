# Notification Specification

D049 approves notification channels and categories. Hot Match reminder selectors and operational notices retain their P0.4 rules. SMS phone confirmation and sign-in are governed separately from SMS notifications. [Events Section Specification](EVENTS_SECTION_SPECIFICATION.md).

## P0.7.7 — Notifications

Support:

- In-app notification history.
- Push notifications.
- Email notifications.
- Future SMS notifications where approved.

Android push notifications precede iOS push notifications.

SMS notifications remain disabled during development.

Notification categories include:

- New matches.
- Incoming likes.
- Super Likes.
- First impressions.
- New messages.
- Hot Match reminders.
- Profile recommendations.
- Product announcements.
- Promotional communications.
- Security alerts.
- Verification decisions.
- Moderation decisions.
- Appeal outcomes.
- Subscription receipts.
- Material legal changes.

Support individual preferences for optional notifications.

Separate promotional consent from essential account communications.

Minimize sensitive dating information in lock-screen notifications.

Preserve all previously approved event reminder and notification policies.

D276 requires advance renewal notice support through the future notification architecture. Resolve reminders from the current assurance decision and expiry, deduplicate by decision and notice window, and cancel stale notices after renewal, revocation or supersession. Keep external previews private and expiry enforcement independent of delivery. Exact lead times and channels require their normal approval. [P8.1-T001 contract](P8_1_VERIFICATION_PRIVACY_CONTRACT.md)
