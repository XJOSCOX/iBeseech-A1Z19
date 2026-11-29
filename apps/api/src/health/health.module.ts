import { Module, type DynamicModule } from '@nestjs/common';
import { HealthController } from './health.controller.js';
import { HealthService } from './health.service.js';

@Module({
  controllers: [HealthController],
  providers: [HealthService],
})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- Nest uses the decorated class as the module token.
export class HealthModule {
  static configure(database: DynamicModule): DynamicModule {
    return { module: HealthModule, imports: [database] };
  }
}
