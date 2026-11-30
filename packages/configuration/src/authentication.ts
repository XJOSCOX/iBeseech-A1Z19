import { isRestrictedDevelopment } from './application.js';
import type { ApplicationEnvironment } from './client.js';
import type { EnvironmentReader } from './validation.js';

export const authenticationVariables = [
  'AUTH_EMAIL_AVAILABLE',
  'AUTH_PASSWORD_SIGNIN_AVAILABLE',
  'AUTH_OTP_SIGNIN_AVAILABLE',
  'AUTH_GOOGLE_AVAILABLE',
  'AUTH_FACEBOOK_AVAILABLE',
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
  const passwordRequested = reader.flag('AUTH_PASSWORD_SIGNIN_AVAILABLE');
  const otpRequested = reader.flag('AUTH_OTP_SIGNIN_AVAILABLE');
  const passwordAllowed = isRestrictedDevelopment(environment);
  if (passwordRequested && !passwordAllowed)
    reader.addIssue('AUTH_PASSWORD_SIGNIN_AVAILABLE', 'protected');
  if (passwordRequested && !emailAvailable && passwordAllowed)
    reader.addIssue('AUTH_PASSWORD_SIGNIN_AVAILABLE', 'prerequisite');
  if (otpRequested && !emailAvailable)
    reader.addIssue('AUTH_OTP_SIGNIN_AVAILABLE', 'prerequisite');
  const ambiguous = passwordRequested && otpRequested;
  if (ambiguous) reader.addIssue('AUTH_EMAIL_AVAILABLE', 'protected');
  return {
    emailAvailable: emailAvailable && !ambiguous,
    passwordSigninAvailable:
      passwordRequested && passwordAllowed && emailAvailable && !ambiguous,
    otpSigninAvailable: otpRequested && emailAvailable && !ambiguous,
    googleAvailable: available('AUTH_GOOGLE_AVAILABLE', true),
    facebookAvailable: available('AUTH_FACEBOOK_AVAILABLE', true),
    phoneAvailable: available('AUTH_PHONE_AVAILABLE', allowPhone),
    phoneConfirmationAvailable: available(
      'PHONE_CONFIRMATION_AVAILABLE',
      allowPhone,
    ),
  };
}
