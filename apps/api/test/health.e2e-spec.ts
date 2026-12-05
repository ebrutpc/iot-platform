import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './support/test-app.js';

describe('GET /health (NodeAdapter)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('reports the service as up', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);

    expect(res.body).toEqual({ status: 'ok' });
  });

  it('is not rate limited, so container probes never fail because of throttling', async () => {
    const app2 = await createTestApp({ THROTTLE_LIMIT: '1' });
    try {
      for (let i = 0; i < 3; i++) {
        await request(app2.getHttpServer()).get('/health').expect(200);
      }
    } finally {
      await app2.close();
    }
  });
});
