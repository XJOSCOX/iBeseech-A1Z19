import {
  LayoutDashboard,
  Users,
  UsersRound,
  Layers,
  ShieldCheck,
  Flag,
  CalendarDays,
  CreditCard,
  FileText,
  SlidersHorizontal,
  ScrollText,
  Settings,
} from 'lucide-react';

export const navigation = [
  {
    slug: '',
    label: 'Overview',
    description: 'Organization overview',
    icon: LayoutDashboard,
  },
  {
    slug: 'staff',
    label: 'Staff',
    description: 'Staff accounts, invitations, and permissions.',
    icon: UsersRound,
  },
  {
    slug: 'packages',
    label: 'Access Packages',
    description: 'Package versions, approvals, and assignments.',
    icon: Layers,
  },
  {
    slug: 'members',
    label: 'Members',
    description: 'Member records and account lifecycle.',
    icon: Users,
  },
  {
    slug: 'verification',
    label: 'Verification',
    description: 'Verification intake and review.',
    icon: ShieldCheck,
  },
  {
    slug: 'moderation',
    label: 'Moderation',
    description: 'Moderation queues and case review.',
    icon: Flag,
  },
  {
    slug: 'events',
    label: 'Events',
    description: 'Dating event operations.',
    icon: CalendarDays,
  },
  {
    slug: 'subscriptions',
    label: 'Subscriptions',
    description: 'Membership and subscription support.',
    icon: CreditCard,
  },
  {
    slug: 'legal',
    label: 'Legal',
    description: 'Policy documents and publication oversight.',
    icon: FileText,
  },
  {
    slug: 'configuration',
    label: 'Configuration',
    description: 'Protected configuration and authorized business settings.',
    icon: SlidersHorizontal,
  },
  {
    slug: 'audit-logs',
    label: 'Audit Logs',
    description: 'Privileged activity and audit review.',
    icon: ScrollText,
  },
  {
    slug: 'settings',
    label: 'Settings',
    description: 'Local display preferences and component preview.',
    icon: Settings,
  },
] as const;
