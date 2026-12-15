import { describe, expect, it } from 'vitest';
import { modelAuditQuerySchema } from './modelAudit.js';

describe('model audit query boundaries', () => {
  it('parses pagination and an offset-aware date interval', () => {
    expect(modelAuditQuerySchema.parse({ page: '2', pageSize: '10', from: '2026-12-01T00:00:00+08:00', to: '2026-12-02T00:00:00+08:00' })).toMatchObject({ page: 2, pageSize: 10 });
    expect(modelAuditQuerySchema.parse({ providerId: 'default' })).toEqual({ providerId: 'default', page: 1, pageSize: 20 });
  });
  it.each([
    { page: 0 }, { pageSize: 101 }, { status: 'unexpected' }, { projectId: 'anything' },
    { providerId: ['default', 'default'] }, { modelId: '' }, { sort: 'DROP TABLE model_calls' },
    { from: '2026-12-02T00:00:00Z', to: '2026-12-01T00:00:00Z' },
  ])('rejects invalid filters: %j', query => expect(modelAuditQuerySchema.safeParse(query).success).toBe(false));
});
