# Localization Specification

Apply the eight approved application languages to the Android-first client, including pre-authentication documents and acknowledgment, onboarding, verification, notifications and restricted access. Record both document version and language. Keep language independent of dating location. [Authentication Specification](AUTHENTICATION_SPECIFICATION.md).

D028 and D033 establish initial application language coverage and cultural formatting. Language, dating location and market activation are separate controls.

## P0.5.2 — Supported languages

Support eight initial application languages:

- English — en.
- French — fr.
- Haitian Creole — ht.
- Spanish — es.
- Portuguese — pt.
- German — de.
- Italian — it.
- Dutch — nl.

Localization must cover:

- Application interface.
- Registration.
- Authentication.
- Profile management.
- Discovery.
- Messaging interfaces.
- Dating programs.
- Verification instructions.
- Safety Center.
- Notifications.
- Membership management.
- Account settings.
- Privacy controls.
- Legal documents.
- Appeals and reporting workflows.

Use supported device language as the initial default, with English fallback.

Members can independently change application language without changing their dating location.

Support multiple profile languages.

Legal translations require appropriate review. Customer support availability must reflect actual operational language coverage.

Platinum automatic message translation remains subject to privacy, provider and financial validation.

Founder Center must support language activation, localization management and translation completeness monitoring.

## P0.5.7 — Localization and cultural considerations

Support:

- Regional date formatting.
- 12-hour and 24-hour time formatting.
- Miles and kilometers.
- Feet/inches and centimeters.
- Supported local currencies.
- International names and characters.
- International telephone numbering.
- Country-specific address formatting where necessary.
- IANA time zones.
- Culturally appropriate profile prompts.
- Regional safety resources.
- Screen-reader accessibility.
- Scalable text.
- Reduced-motion preferences.
- Architectural support for future right-to-left languages.

Do not introduce unnecessary address collection or precise dating-location exposure.

Preserve confirmed membership pricing:

- Free: $0.
- Gold: $5.99 USD/month.
- Platinum: $9.99 USD/month.

Preserve:

- Exactly three membership tiers.
- Monthly billing only.
- Maximum monthly base membership price of $9.99 USD.
- Permanent advertisement-free policy.
- No additional event participation charges.
- No individually purchased benefits at launch.
- No virtual currency at launch.

Support planning for local currencies and potentially lower regional prices.

No regional price changes are authorized by this phase.

Exact exchange-rate policies, regional prices, taxes, rounding, mandatory charges and payment processing remain pending financial and legal approval.

The native foundation uses explicit Android resource locales, including Haitian Creole, with English fallback. Qualified linguistic review remains required. [Implemented Android foundation](ANDROID_LOCALIZATION.md).
