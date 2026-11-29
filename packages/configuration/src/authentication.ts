import { isRestrictedDevelopment } from './application.js';
import type { ApplicationEnvironment } from './client.js';
import type { EnvironmentReader } from './validation.js';

export function readAuthentication(
  reader: EnvironmentReader,
  environment: ApplicationEnvironment,
  publishableConfigured: boolean,
) {
  const allowPhone = !isRestrictedDevelopment(environment);
  const available = (variable: string, allowed: boolean) => {
    const requested = reader.permittedFlag(variable, allowed);
    if (requested && !publishableConfigured)
      reader.addIssue(variable, 'prerequisite');
    return requested && publishableConfigured;
  };

  return {
    emailAvailable: available('AUTH_EMAIL_AVAILABLE', true),
    googleAvailable: available('AUTH_GOOGLE_AVAILABLE', true),
    phoneAvailable: available('AUTH_PHONE_AVAILABLE', allowPhone),
    phoneConfirmationAvailable: available(
      'PHONE_CONFIRMATION_AVAILABLE',
      allowPhone,
    ),
  };
}
