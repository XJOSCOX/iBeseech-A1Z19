# Event Engine

The [Dating Program Engine Specification](DATING_PROGRAM_ENGINE_SPECIFICATION.md) is the current reusable product architecture under D026. The [Events section](EVENTS_SECTION_SPECIFICATION.md) specifies discovery, reservations, reminders and member-visible statuses. The [Hot Match specification](HOT_MATCH_SPECIFICATION.md) supplies the launch program's regional schedule, queue, consent, conversation, completion and recovery rules.

P2 must design and validate authoritative transitions and state boundaries, transaction ordering, idempotency, notification delivery and recovery. The older draft event and participant state lists are superseded as product-facing terminology. Data modeling and delivery mechanisms remain open. Hot Match is the only launch program. Future concepts require independent approval and activation gates.
