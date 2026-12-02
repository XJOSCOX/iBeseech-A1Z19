import {
  Activity,
  KeyRound,
  Layers,
  LayoutDashboard,
  ListChecks,
  MailPlus,
  ScrollText,
  Settings,
  SlidersHorizontal,
  Users,
  UsersRound,
} from 'lucide-react';

export const navigation = [
  {
    slug: '',
    label: 'Overview',
    description: 'Administration home',
    icon: LayoutDashboard,
    group: 'Workspace',
  },
  {
    slug: 'members',
    label: 'Members',
    description: 'Member records within your assigned scope.',
    icon: Users,
    group: 'People',
  },
  {
    slug: 'staff',
    label: 'Staff directory',
    description: 'Staff accounts and assigned authority.',
    icon: UsersRound,
    group: 'People',
  },
  {
    slug: 'invitations',
    label: 'Invitations',
    description: 'Review applications and manage governed invitations.',
    icon: MailPlus,
    group: 'People',
  },
  {
    slug: 'packages',
    label: 'Roles and permissions',
    description: 'Access packages, versions, and approvals.',
    icon: Layers,
    group: 'Governance',
  },
  {
    slug: 'onboarding',
    label: 'Onboarding',
    description:
      'Manage the questions, media and preferences members use to set up a profile.',
    icon: ListChecks,
    group: 'Governance',
  },
  {
    slug: 'configuration',
    label: 'Registration settings',
    description: 'Registration capacity and policy revisions.',
    icon: SlidersHorizontal,
    group: 'Governance',
  },
  {
    slug: 'audit-logs',
    label: 'Audit history',
    description: 'Authorized activity and audit integrity.',
    icon: ScrollText,
    group: 'Governance',
  },
  {
    slug: 'system-status',
    label: 'System status',
    description: 'Service and database readiness.',
    icon: Activity,
    group: 'Workspace',
  },
  {
    slug: 'account',
    label: 'Account and security',
    description: 'Your profile, password, and active sessions.',
    icon: KeyRound,
    group: 'Personal',
  },
  {
    slug: 'settings',
    label: 'Appearance',
    description: 'Display preferences for this browser.',
    icon: Settings,
    group: 'Personal',
  },
] as const;

export function visibleNavigation(areas: readonly string[]) {
  return navigation.filter(({ slug }) => areas.includes(slug));
}

const sectionIntros = new Set([
  'members',
  'staff',
  'invitations',
  'system-status',
]);

export function hasSectionIntro(section: string) {
  return sectionIntros.has(section);
}
