export const text = {
  common: {
    local: 'Local',
    unavailable: 'Unavailable',
    close: 'Close',
    back: 'Return to Overview',
  },
  shell: {
    skip: 'Skip to content',
    nav: 'Administration Center navigation',
    open: 'Open navigation',
    collapse: 'Collapse sidebar',
    expand: 'Expand sidebar',
    appearance: 'Appearance',
  },
  theme: { light: 'Light', dark: 'Dark', system: 'System' },
  overview: {
    title: 'Overview',
    description: 'Monitor membership, safety, and platform operations.',
    metrics: [
      { label: 'Members', detail: 'Membership records' },
      { label: 'Verification', detail: 'Verification queue' },
      { label: 'Moderation reports', detail: 'Reports awaiting review' },
      { label: 'Active events', detail: 'Current event operations' },
    ],
    activity: 'Platform activity',
    noActivity: 'Activity feed unavailable',
    noActivityDetail:
      'Activity will appear when an authorized audit and events feed is connected.',
    connections: 'Connections',
    connectionsDetail:
      'The local preview is isolated from operational systems.',
    systems: ['Staff authentication', 'Administrative API', 'Database'],
  },
  placeholder: {
    title: 'This area is unavailable',
    details:
      'Operational access is pending approved implementation and authorization.',
    legal: [
      'Terms of Service, Privacy Policy and Cookie Policy',
      'Document versions, language variants and effective dates',
      'Draft and publication workflows, acceptance requirements and audited publication history',
    ],
    configuration: [
      'Protected environment configuration stays server-owned.',
      'Authorized business settings will use reviewed administrative workflows.',
    ],
  },
  settings: {
    title: 'Settings',
    appearance: 'Display preferences',
    description: 'Choose the display mode for this browser.',
    sample: 'Component preview',
    sampleDescription: 'Try the reusable controls with sample input.',
    input: 'Sample text',
    inputPrompt: 'Enter sample text',
    select: 'Sample category',
    options: ['General', 'Support'],
    checkbox: 'Include sample details',
    switch: 'Show sample accent',
    actions: 'Sample actions',
    dialog: 'Preview dialog',
    dialogText: 'This dialog demonstrates local interface behavior.',
    menu: 'More options',
    notice: 'Sample information',
    noticeBody: 'Changes here affect only this component preview.',
    table: 'Sample component states',
    tableColumns: ['Component', 'Status'],
  },
  states: {
    loading: 'Loading page…',
    error: 'This page could not load',
    errorDescription: 'Try loading the page again.',
    retry: 'Try again',
    missing: 'Page not found',
    missingDescription:
      'This address does not match an available Administration Center destination.',
  },
} as const;
