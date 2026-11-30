# Founder Center Design System

P3-T023 adds the design system after P3-T022 passed local validation. The application remains a local preview under D140–D141. [Foundation and startup](FOUNDER_CENTER_FOUNDATION.md).

## Layout and appearance

The shared shell has a Local indicator, skip link, route-aware navigation, a collapsible desktop sidebar, a keyboard-accessible mobile dialog drawer, and breadcrumbs on secondary pages. The navigation metadata exposes Overview, Members, Verification, Moderation, Events, Subscriptions, Legal, Configuration, Audit Logs and Settings. The overview reports members, verification, moderation reports, active events and activity as unavailable. Settings contains local display preferences and a sandbox of sample controls. The remaining destinations explain their future scope. Legal and Configuration expose only descriptions.

`src/styles/globals.css` owns semantic color, type, spacing, radius, elevation, icon, motion and responsive tokens and maps the base tokens to Tailwind. Appearance defaults to System. CSS responds to operating system changes and reduced-motion preferences. A static prepaint script reads the saved appearance before rendering, and the native select updates the document and local preference. The two stored values are the appearance and sidebar choices. No operational identifiers or session data are stored.

`src/config` owns copy, navigation and appearance settings. `src/components/layout` owns layout and shared display preferences. `src/components/ui` supplies primary and secondary buttons, icon buttons, text fields, selects, checkboxes, switches, cards, statuses, tables, native dialogs and disclosures, empty states and notices. App Router boundaries provide loading, error and not-found states. Pagination is deferred until a real paginated collection exists.

## Local validation

Run from the repository root.

| Command or check | Result |
|---|---|
| `npm ci --ignore-scripts` | Passed with one root lockfile. Existing pinned package versions retained. |
| `npm run build --workspace @ibeseech/founder` and `npm run typecheck --workspace @ibeseech/founder` | Passed. Overview and nine secondary routes prerendered. |
| `npm run lint --workspace @ibeseech/founder` and `npm run lint` | Passed. |
| `npm test --workspace @ibeseech/founder` | Two configuration and security tests passed. |
| `npm run test:browser --workspace @ibeseech/founder` with a local server and Chrome installed | Four isolated headless Playwright Core 1.65.1 tests passed. Covered sidebar persistence, route and placeholder behavior, invalid paths, desktop and narrow layout, keyboard focus and Escape, Light/Dark/System persistence, reduced motion, and sample input, switch, table, dialog and menu behavior. |
| Local smoke checks | Development and start modes each listened only on 127.0.0.1:3200, returned 200 for Overview and 404 for an invalid route, and sent expected mode-specific security headers. |
| `npm audit --json` | Zero reported vulnerabilities. |
| `npm test` | 66 backend cases passed using local tests and fixtures. |
| Android Gradle build and checks | Development and instrumentation APKs built. All 62 JVM and 20 API 36 emulator cases passed. APK signature, packaged policy hashes, protected backup/extraction settings, cleartext denial and canonical HTTPS API origin verified. Android Lint reported zero errors and 15 existing advisories. ktlint passed. |

The first headless run exposed two test assertions for the heading timing and normalized CSS duration. The corrected run passed all four cases. Tested navigation made no third-party requests and no browser execution errors. Loading and error boundaries compiled. The browser exercised the empty state and the actual 404, with no deliberately broken production route. No owner browser was opened or controlled.

## Owner review

1. From the root, run `npm run dev --workspace @ibeseech/founder` and open [the local preview](http://127.0.0.1:3200).
2. Inspect the Overview and use the sidebar controls. Resize the browser to verify the mobile drawer. Use Tab and Escape to check keyboard navigation and dialog dismissal.
3. Change Appearance to Light, Dark and System. Reload to verify persistence. Check the System choice against your device’s appearance.
4. Open Settings and try the sample components. Review Legal and Configuration for their placeholder scope.
5. Press **Ctrl+C** in the terminal to stop the server.

D142 records ChatGPT repository documentation review and explicit owner acceptance for T022 and T023. The owner confirmed local operation. Individual manual check outcomes were not supplied. Hosting, staff identity, privileged authorization and operational integrations require their separate approvals and security evidence. D129, D132, D137, D138, the tester and market restrictions, 56 outstanding decisions, AUD-001–003, RISK-025 and provider-internal TLS uncertainty remain in force.
