/** Platform admin read-only view of one salon. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { one, pool, runAsBusiness } from '../src/db.js';
import { DEMO_SLUG, key } from './helpers.js';

let app: Express;
let bizId = 0;
let owner: Record<string, string> = {};
let p: Record<string, string> = {};
const SLUG = `view-${Date.now().toString(36)}`;

beforeAll(async () => {
  app = createApp();
  const r = await request(app).post('/api/v1/signup').send({ salon_name: 'View Test', slug: SLUG, owner_name: 'Vi', email: 'vi@example.com', username: 'owner', password: 'correct-horse-1' });
  expect(r.status).toBe(201);
  bizId = r.body.business.id;
  owner = { Authorization: `Bearer ${r.body.token}`, 'X-Terminal-Key': r.body.terminal_key };
  expect((await request(app).post('/api/v1/cards').set(owner).set('Idempotency-Key', key()).send({ face_value_cents: 2500 })).status).toBe(201);
  p = { Authorization: `Bearer ${(await request(app).post('/api/v1/platform/login').send({ password: 'platform-test-pw' })).body.token}` };
});
afterAll(async () => {
  await pool.end();
});

describe('platform read-only view', () => {
  let v: Record<string, string> = {};

  it('only the platform admin can open a view', async () => {
    expect((await request(app).post(`/api/v1/platform/businesses/${bizId}/view`).set(owner)).status).toBe(401);
    const r = await request(app).post(`/api/v1/platform/businesses/${bizId}/view`).set(p);
    expect(r.status).toBe(201);
    expect(r.body.expires_in).toBe(1800);
    expect(r.body.business.slug).toBe(SLUG);
    v = { Authorization: `Bearer ${r.body.token}` };
    const logged = await runAsBusiness(bizId, () => one<{ n: number }>(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'platform.viewed'`));
    expect(logged!.n).toBe(1);
  });

  it('can read the salon', async () => {
    const me = await request(app).get('/api/v1/auth/me').set(v);
    expect(me.status).toBe(200);
    expect(me.body.user.role).toBe('VIEWER');
    expect(me.body.business.slug).toBe(SLUG);
    const cards = await request(app).get('/api/v1/cards?status=all').set(v);
    expect(cards.status).toBe(200);
    expect(cards.body.data).toHaveLength(1);
    expect((await request(app).get('/api/v1/history').set(v)).status).toBe(200);
    expect((await request(app).get('/api/v1/dashboard/summary').set(v)).status).toBe(200);
    expect((await request(app).get(`/api/v1/cards/${cards.body.data[0].id}`).set(v)).status).toBe(200);
  });

  it('cannot change anything, export or download backups', async () => {
    const issue = await request(app).post('/api/v1/cards').set(v).set('Idempotency-Key', key()).send({ face_value_cents: 1000 });
    expect(issue.status).toBe(403);
    expect(issue.body.code).toBe('READ_ONLY');
    expect((await request(app).put('/api/v1/settings/general').set(v).set('Idempotency-Key', key()).send({ business_name: 'Hacked' })).status).toBe(403);
    expect((await request(app).get('/api/v1/cards/export.csv').set(v)).status).toBe(403);
    expect((await request(app).get('/api/v1/data/export.json').set(v)).status).toBe(403);
    expect((await request(app).get('/api/v1/data/backups').set(v)).status).toBe(403);
  });

  it('is pinned to that one salon', async () => {
    const other = await request(app).get('/api/v1/cards').set(v).set('X-Business', DEMO_SLUG);
    expect(other.status).toBe(401);
  });

  it('signing out is allowed and logged', async () => {
    expect((await request(app).post('/api/v1/auth/logout').set(v).set('Idempotency-Key', key())).status).toBe(200);
    expect((await request(app).get('/api/v1/cards').set(v)).status).toBe(401);
    const ended = await runAsBusiness(bizId, () => one<{ n: number }>(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'platform.view_ended' AND actor_id IS NULL`));
    expect(ended!.n).toBe(1);
  });

  it('suspended salons must be reactivated first', async () => {
    await request(app).post(`/api/v1/platform/businesses/${bizId}/status`).set(p).send({ status: 'SUSPENDED' });
    expect((await request(app).post(`/api/v1/platform/businesses/${bizId}/view`).set(p)).status).toBe(409);
    await request(app).post(`/api/v1/platform/businesses/${bizId}/status`).set(p).send({ status: 'ACTIVE' });
  });
});
