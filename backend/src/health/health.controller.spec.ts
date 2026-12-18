import { Test, TestingModule } from '@nestjs/testing';
import { Database, NoDatabase } from '../db/database';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  let controller: HealthController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [{ provide: Database, useClass: NoDatabase }],
    }).compile();

    controller = module.get<HealthController>(HealthController);
  });

  it('reports ok', () => {
    expect(controller.check()).toEqual({ status: 'ok' });
  });

  it('is ready without a database when none is configured', async () => {
    await expect(controller.ready()).resolves.toEqual({
      status: 'ok',
      database: 'not configured',
    });
  });
});
