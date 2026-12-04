import { Controller, Get, Header, Inject } from '@nestjs/common';
import type { EnvironmentInput } from '@ibeseech/configuration/server';
import type { ApiConfiguration } from './config/api-configuration.js';

export const VERSION = Symbol('VERSION');
// Increment build once per new backend release. Version changes require approval.
const release = Object.freeze({ version: 1, build: 17 });

export function versionPayload(
  configuration: ApiConfiguration,
  input: EnvironmentInput,
) {
  const candidate = input.RENDER_GIT_COMMIT;
  const revision =
    configuration.environment === 'development' &&
    configuration.listenerHost === '0.0.0.0' &&
    input.RENDER === 'true' &&
    input.RENDER_SERVICE_TYPE === 'web' &&
    input.RENDER_EXTERNAL_HOSTNAME === 'ibeseech-api-dev.onrender.com' &&
    candidate &&
    /^[0-9a-f]{40}$/.test(candidate)
      ? candidate
      : undefined;
  return Object.freeze({
    application: configuration.name,
    ...release,
    environment: configuration.environment,
    ...(revision ? { gitRevision: revision } : {}),
  });
}

@Controller('version')
export class VersionController {
  constructor(
    @Inject(VERSION)
    private readonly payload: ReturnType<typeof versionPayload>,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  read() {
    return this.payload;
  }
}
