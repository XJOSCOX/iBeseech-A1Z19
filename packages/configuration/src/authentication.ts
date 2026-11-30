import { isRestrictedDevelopment } from './application.js';
import type { ApplicationEnvironment } from './client.js';
import type { EnvironmentReader } from './validation.js';

export const authenticationVariables = [
  'AUTH_EMAIL_AVAILABLE',
  'AUTH_PASSWORD_SIGNIN_AVAILABLE',
  'AUTH_OTP_SIGNIN_AVAILABLE',
  'AUTH_GOOGLE_AVAILABLE',
  'AUTH_PHONE_AVAILABLE',
  'PHONE_CONFIRMATION_AVAILABLE',
  'PUBLIC_REGISTRATION_ALLOWED',
] as const;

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

  const emailAvailable = available('AUTH_EMAIL_AVAILABLE', true);
  const emailMethod = (variable: string, allowed: boolean) => {
    const requested = reader.permittedFlag(variable, allowed);
    if (requested && !emailAvailable) reader.addIssue(variable, 'prerequisite');
    return requested && emailAvailable;
  };
  return {
    emailAvailable,
    passwordSigninAvailable: emailMethod(
      'AUTH_PASSWORD_SIGNIN_AVAILABLE',
      isRestrictedDevelopment(environment),
    ),
    otpSigninAvailable: emailMethod('AUTH_OTP_SIGNIN_AVAILABLE', true),
    googleAvailable: available('AUTH_GOOGLE_AVAILABLE', true),
    phoneAvailable: available('AUTH_PHONE_AVAILABLE', allowPhone),
    phoneConfirmationAvailable: available(
      'PHONE_CONFIRMATION_AVAILABLE',
      allowPhone,
    ),
  };
}
