# Design Token Specification

Use semantic design tokens at app/theme boundaries. Screens and reusable components read mapped tokens through Compose Material 3 or web theme declarations. Keep light, dark and system modes centralized. System mode follows the platform setting and responds to changes. Token names express purpose, so payload and business logic stay independent of palette.

| Family | Semantic examples |
|---|---|
| Primary and secondary colors | Primary, on-primary, secondary, on-secondary |
| Background and surfaces | Background, surface, raised-surface, overlay, scrim |
| Text and borders | Primary text, secondary text, inverse text, subtle/strong border |
| Interaction | Focus ring, hover, pressed, selected and disabled; support non-color cues |
| Status | Success, warning, error, on-status and status-surface |
| Typography | Display, heading, body, caption, label and scalable line-height |
| Spacing and dimensions | Semantic spacing scale, control height, accessible target, responsive bounds |
| Shapes and radius | Container, control, dialog and independent radius roles |
| Elevation | Flat, raised, dialog and overlay |
| Motion | Duration/easing roles and reduced-motion overrides |
| Icons | Semantic names, approved sizes/stroke and accessibility labels where applicable |

Use centralized Android Material 3 color, typography and shape definitions with owned extensions for other families. Web uses controlled CSS custom properties or equivalent token generation in each independently built app. A shared token vocabulary or source artifact may produce separate outputs. Keep public and admin runtime bundles separate. Justify component-only geometry (for example, a crop aspect ratio) locally when no reusable token applies; literal global theme values stay in the theme. Test contrast, text scaling, focus, RTL readiness, reduced motion and all theme modes.

Use localized resources for user-facing strings, plurals, patterned values, content descriptions and error keys. Preserve en, fr, ht, es, pt, de, it and nl with approved fallback and publication policies. No final logo, palette, fonts, slogan or visual assets without explicit owner approval. Placeholder tokens support development and are marked unapproved for public brand use. [Design system](DESIGN_SYSTEM.md) · [Localization](LOCALIZATION_SPECIFICATION.md) · [Web standards](WEB_CODING_STANDARDS.md).
