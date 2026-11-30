const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createBridgeRouter } = require('../nexus-bridge/router');

const GUILD = '1200000000000000001', ACTOR = '1200000000000000002', OTHER = '1200000000000000009';
const TOKEN = 'fixture-bridge-credential-for-tests-only';
async function fixture(t) {
  const calls = [];
  const router = createBridgeRouter({
    store: { isPostgres: () => true },
    config: () => ({ enabled: true, token: TOKEN, discordToken: 'fixture' }),
    settings: { getSettings: () => ({ guild: { guildId: GUILD } }) },
    fetchImpl: async () => ({ status: 200, ok: true, json: async () => ({ user: { id: ACTOR }, roles: [] }) }),
    advent: {
      publicState: async guild => { calls.push(['public', guild]); return { title: 'Fixture', days: [] }; },
      image: async guild => { calls.push(['image', guild]); return Buffer.from('fixture'); },
      personalState: async (guild, actor) => { calls.push(['me', guild, actor]); return { discordUserId: actor, claims: [] }; },
      open: async (guild, actor, body) => { calls.push(['open', guild, actor, body]); return { claim: { day: 1, status: 'pending' } }; },
    },
  });
  const app = express(); app.use(router);
  const server = await new Promise(resolve => { const value = app.listen(0, '127.0.0.1', () => resolve(value)); });
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  const request = (path, init = {}) => fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    ...init, headers: { Authorization: `Bearer ${TOKEN}`, 'X-Arki-Guild-Id': GUILD, ...init.headers },
  });
  return { calls, request };
}

test('homepage calendar reads need the server credential and correct guild, but no player identity', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('/advent/public')).status, 200);
  assert.equal((await f.request('/advent/public', { headers: { Authorization: 'Bearer wrong' } })).status, 401);
  assert.equal((await f.request('/advent/public', { headers: { 'X-Arki-Guild-Id': OTHER } })).status, 403);
  assert.deepEqual(f.calls, [['public', GUILD]]);
  const image = await f.request('/advent/image');
  assert.match(image.headers.get('content-type'), /image\/png/);
  assert.equal(image.headers.get('cache-control'), 'private, no-store');
});

test('opening requires an authenticated member assertion and ignores all body/query player IDs', async t => {
  const f = await fixture(t);
  const init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ year: 2026, day: 1, userId: OTHER, guildId: OTHER }) };
  assert.equal((await f.request('/advent/open', init)).status, 400);
  const response = await f.request(`/advent/open?userId=${OTHER}`, {
    ...init, headers: { ...init.headers, 'X-Arki-Actor-Id': ACTOR },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(f.calls, [['open', GUILD, ACTOR, { year: 2026, day: 1 }]]);
});

test('personal calendar cannot be read without a member and all unrelated writes remain forbidden', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('/advent/me')).status, 400);
  const response = await f.request(`/advent/me?userId=${OTHER}`, { headers: { 'X-Arki-Actor-Id': ACTOR } });
  assert.equal((await response.json()).discordUserId, ACTOR);
  for (const [path, method] of [['/account', 'POST'], ['/advent/me', 'POST'], ['/advent/open', 'DELETE'], ['/advent/public', 'POST']]) {
    assert.equal((await f.request(path, { method })).status, 405);
  }
});
