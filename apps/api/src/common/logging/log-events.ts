export const lifecycleEvents = {
  'application.started': ['info', 'application'],
  'application.configuration.validated': ['trace', 'configuration'],
  'application.configuration.failed': ['error', 'configuration'],
  'application.startup.failed': ['fatal', 'application'],
  'application.shutdown.started': ['info', 'application'],
  'application.shutdown.completed': ['info', 'application'],
  'application.shutdown.failed': ['error', 'application'],
  'application.shutdown.deadline_exceeded': ['error', 'application'],
  'location.cleanup.failed': ['warn', 'location'],
  'location.cleanup.recovered': ['info', 'location'],
  'location.cleanup.drain_timed_out': ['error', 'location'],
  'discovery.retention.failed': ['warn', 'discovery'],
  'discovery.retention.recovered': ['info', 'discovery'],
  'discovery.retention.contended': ['warn', 'discovery'],
  'discovery.retention.backlog': ['info', 'discovery'],
  'auth.retention.failed': ['warn', 'auth'],
  'auth.retention.recovered': ['info', 'auth'],
  'auth.retention.contended': ['warn', 'auth'],
  'auth.retention.backlog': ['info', 'auth'],
  'operational.retention.drain_timed_out': ['error', 'database'],
  'media.processing.failed': ['warn', 'media'],
  'media.cleanup.failed': ['warn', 'media'],
  'media.cleanup.recovered': ['info', 'media'],
  'media.maintenance.drain_timed_out': ['error', 'media'],
  'database.initialization.started': ['info', 'database'],
  'database.certificate_trust.missing': ['error', 'database'],
  'database.connection.established': ['info', 'database'],
  'database.connection.failed': ['error', 'database'],
  'realtime.poll.failed': ['warn', 'realtime'],
  'realtime.poll.recovered': ['info', 'realtime'],
  'realtime.shutdown.drain_timed_out': ['warn', 'realtime'],
  'database.cleanup.completed': ['info', 'database'],
  'database.cleanup.failed': ['error', 'database'],
  'http.initialization.started': ['debug', 'http'],
  'http.listener.started': ['info', 'http'],
  'http.listener.failed': ['error', 'http'],
} as const;

export type LifecycleEvent = keyof typeof lifecycleEvents;

export const severity = {
  trace: 10,
  debug: 20,
  info: 30,
  warn: 40,
  error: 50,
  fatal: 60,
  silent: Infinity,
} as const;

export type LogSeverity = Exclude<keyof typeof severity, 'silent'>;
export type DatabaseFailureCategory =
  'configuration' | 'target' | 'connection' | 'identity' | 'timeout';

export const operationalRetentionCategories = [
  'query_budget',
  'exposure',
  'location_budget',
  'distance_disclosures',
  'page_snapshots',
  'media_leases',
  'credential_attempts',
  'discovery_startup',
] as const;
export type OperationalRetentionCategory =
  (typeof operationalRetentionCategories)[number];
