import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { database } from '../config/database.js';

const app = createApp();

describe('Web API', () => {
  afterAll(async () => {
    await database.close();
  });

  it('returns health without opening a database connection', async () => {
    const response = await request(app.callback()).get('/api/v1/health');
    expect(response.status).toBe(200);
    expect(response.headers['x-request-id']).toBeTypeOf('string');
    expect(response.body).toMatchObject({ status: 'ok', service: '@xhm-design/webapi' });
  });

  it('returns the stable JSON error envelope', async () => {
    const response = await request(app.callback()).get('/api/v1/missing');
    expect(response.status).toBe(404);
    expect(response.body.error).toMatchObject({ code: 'NOT_FOUND', details: [] });
    expect(response.body.error.requestId).toBeTypeOf('string');
  });

  it('reports the selected model adapter without exposing credentials', async () => {
    const response = await request(app.callback()).get('/api/v1/model/status');
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ providerType: 'mock', configured: true, mode: 'development' });
    expect(JSON.stringify(response.body)).not.toContain('MODEL_API_KEY');
  });

  it('validates folder import requests before opening a database connection', async () => {
    const response = await request(app.callback())
      .post('/api/v1/projects/import')
      .send({ name: '空文件夹', files: [] });
    expect(response.status).toBe(400);
    expect(response.body.error).toMatchObject({ code: 'INVALID_ARGUMENT' });
    expect(response.body.error.requestId).toBeTypeOf('string');
  });

  it('rejects invalid layout preferences before accessing a project', async () => {
    const response = await request(app.callback())
      .put('/api/v1/projects/a56c7d7c-5fc4-4a7a-8107-8416bde1a15f/layout')
      .send({ viewportOrder: ['mobile', 'desktop', 'mobile'] });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_ARGUMENT');
  });

  it('validates file rename requests before accessing a project', async () => {
    const response = await request(app.callback())
      .post('/api/v1/projects/a56c7d7c-5fc4-4a7a-8107-8416bde1a15f/file/rename')
      .send({ baseRevisionId: 'a56c7d7c-5fc4-4a7a-8107-8416bde1a15f', path: 'index.html', name: '../other.html' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_ARGUMENT');
  });

  it('validates audit pagination and identifiers before querying MySQL', async () => {
    const response = await request(app.callback()).get('/api/v1/model-settings/calls?pageSize=1000');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_ARGUMENT');
    expect((await request(app.callback()).get('/api/v1/model-settings/calls/not-a-uuid/response')).status).toBe(400);
  });

  it('rejects invalid model configuration input without exposing the submitted key', async () => {
    const response = await request(app.callback()).post('/api/v1/model-settings/providers')
      .send({ name: 'test', host: 'file:///tmp/private', apiKey: 'do-not-echo-this-secret' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_ARGUMENT');
    expect(JSON.stringify(response.body)).not.toContain('do-not-echo-this-secret');
  });
});
