export type ApplicationEnvironment =
  'local' | 'development' | 'staging' | 'production';

export interface ClientConfiguration {
  readonly name: string;
  readonly environment: ApplicationEnvironment;
}

export function projectClientConfiguration(
  application: ClientConfiguration,
): ClientConfiguration {
  return { name: application.name, environment: application.environment };
}
