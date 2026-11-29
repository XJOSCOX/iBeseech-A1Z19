# Functional Access Specification

D051 applies the existing five-role and 15-package model to Founder Center authentication settings. Any new capability follows the registered, authorized package model with backend enforcement. Staff tools remain separate from member dating. [Founder Center Specification](FOUNDER_CENTER_SPECIFICATION.md).

D035 extends D025 with custom packages and adds Safety Screening Reviewer to the prior 14-package baseline. The five roles and protected role limits carry forward. The catalog defines a planning inventory for registered capabilities. [Permission Catalog](PERMISSION_CATALOG.md).

## P0.6.1 — Platform roles and granular permissions

Maintain exactly five platform roles:

- Founder.
- Administrator.
- Moderator.
- Reviewer.
- Member.

Each account has exactly one primary platform role.

Maintain 15 initial functional access packages:

1. Support Agent.
2. Event Manager.
3. Finance Manager.
4. Auditor.
5. Photo Reviewer.
6. Identity Reviewer.
7. Age Reviewer.
8. Appeals Reviewer.
9. Safety Reviewer.
10. Content Reviewer.
11. Analytics Access.
12. Notification Manager.
13. Localization Manager.
14. Legal Manager.
15. Safety Screening Reviewer.

Functional access packages are not platform roles.

Eligible staff may receive multiple packages independently of their primary staff role, subject to protected authority, scope, separation of duties and conflict-of-interest controls.

Ordinary Member accounts cannot receive privileged staff access.

Maintain six independent authorization inputs:

- Platform role.
- Functional access packages.
- Granular permissions.
- Membership entitlements.
- Verification status.
- Account status.

Enforce server-side, deny-by-default authorization.

Founder Center must support:

- Creating custom functional access packages.
- Modifying existing packages.
- Duplicating packages.
- Assigning multiple packages.
- Assigning individual permissions.
- Disabling and archiving packages.
- Previewing effective permissions.
- Reviewing affected staff before publishing package changes.
- Viewing permission assignment history.
- Detecting conflicting responsibilities.

Custom packages may group registered application capabilities but cannot create arbitrary executable permissions or bypass protected authority.

Create a granular permission catalog with stable identifiers, descriptions, eligible roles, scope requirements, sensitivity classifications, delegation eligibility, authentication requirements, audit requirements and conflict restrictions.

Include permission categories for all administrative modules and functional access packages.
