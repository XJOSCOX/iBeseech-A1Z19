import { Controller, Get, Header } from '@nestjs/common';
import { ApplicationError } from '../common/errors/application-error.js';
import { healthPaths } from './health-paths.js';
import { HealthService } from './health.service.js';

@Controller()
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get([healthPaths.general, healthPaths.live])
  @Header('Cache-Control', 'no-store')
  live() {
    return { status: 'alive' };
  }

  @Get(healthPaths.ready)
  @Header('Cache-Control', 'no-store')
  async ready() {
    if (!(await this.health.isReady())) {
      throw new ApplicationError('SERVICE_UNAVAILABLE');
    }
    return { status: 'ready' };
  }
}
