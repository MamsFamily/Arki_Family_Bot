const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const ejs = require('ejs');
const fs = require('node:fs');
const path = require('node:path');
const { createCanvas, loadImage } = require('canvas');
const { defaultConfig } = require('../advent/model');
const { renderCalendar, normalizeBackground, calendarOrder } = require('../advent/image');
const { createAdventRouter } = require('../advent/routes');

test('festive doors are shuffled once per edition with every number appearing exactly once', () => {
  const order = calendarOrder(2026);
  const ordered = Array.from({ length: 24 }, (_, i) => i + 1);
  assert.deepEqual([...order].sort((a, b) => a - b), ordered);
  assert.notDeepEqual(order, ordered);
  assert.deepEqual(order, calendarOrder(2026));
  assert.notDeepEqual(order, calendarOrder(2027));
});

test('calendar renders 24-case images for before, during and after Advent without a photo', async () => {
  const config = defaultConfig(new Date('2026-11-01T00:00:00Z'));
  const before = await renderCalendar(config, null, new Date('2026-11-01T12:00:00Z'));
  const active = await renderCalendar(config, null, new Date('2026-12-12T12:00:00Z'));
  const ended = await renderCalendar(config, null, new Date('2026-12-25T12:00:00Z'));
  const image = await loadImage(active);
  assert.equal(image.width, 1200); assert.equal(image.height, 920);
  assert.notDeepEqual(before, active);
  assert.notDeepEqual(active, ended);
});

test('photo upload validates real image data and normalizes a durable compact JPEG', async () => {
  const source = createCanvas(80, 50);
  const normalized = await normalizeBackground(source.toBuffer('image/png'));
  assert.equal(normalized[0], 255); assert.equal(normalized[1], 216);
  assert.ok(normalized.length < 1024 * 1024);
  assert.ok((await normalizeBackground(normalized)).length > 100);
  await assert.rejects(normalizeBackground(Buffer.from('<svg><script>bad()</script></svg>')), /véritable/);
  const oversized = Buffer.from(source.toBuffer('image/png'));
  oversized.writeUInt32BE(50000, 16);
  await assert.rejects(normalizeBackground(oversized), /trop grande/);
  const rendered = await renderCalendar(defaultConfig(), normalized);
  assert.ok(rendered.length > 100);
});

test('Dashboard EJS compiles with the real sidebar, and every JS-bound control exists', async () => {
  const file = path.join(__dirname, '../web/views/advent.ejs');
  const html = await ejs.renderFile(file, {
    initialError: null, role: 'admin', path: '/avent', discordUser: null, botUser: null,
  });
  assert.match(html, /Calendrier de l’Avent/);
  const script = fs.readFileSync(path.join(__dirname, '../web/public/js/advent.js'), 'utf8');
  for (const match of script.matchAll(/\$\('([^']+)'\)/g)) {
    assert.ok(html.includes(`id="${match[1]}"`), `Missing DOM element ${match[1]}`);
  }
});

async function web(t, auth = true) {
  const config = defaultConfig();
  const requests = [], catalog = { items: [], packs: [], roles: [], channels: [], guildId: '' };
  const repo = {
    init: async () => {},
    config: async () => config, history: async () => [], publication: async () => ({}),
    updatePublication: async patch => requests.push(patch),
    background: async () => null, setBackground: async () => {},
  };
  const app = express();
  app.use(express.json());
  app.use('/avent', createAdventRouter({
    requireAdmin: (req, res, next) => auth ? next() : res.status(401).json({ ok: false }),
    repository: repo, catalogSource: async () => catalog,
  }));
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise(resolve => server.close(resolve)));
  return { base: `http://127.0.0.1:${server.address().port}/avent`, repo, config, requests };
}

test('all calendar endpoints remain behind existing admin authentication', async t => {
  const app = await web(t, false);
  for (const route of ['/api/state', '/api/catalog', '/preview.png?day=1', '/background']) {
    assert.equal((await fetch(app.base + route)).status, 401);
  }
  assert.equal((await fetch(app.base + '/api/publish', { method: 'POST' })).status, 401);
});

test('Dashboard reads real state and preview; simulation and invalid dates never enqueue a publication', async t => {
  const app = await web(t);
  assert.equal((await (await fetch(app.base + '/api/state')).json()).config.days.length, 24);
  assert.equal((await fetch(app.base + '/preview.png?day=24')).headers.get('content-type'), 'image/png');
  assert.equal((await fetch(app.base + '/preview.png?day=25')).status, 400);
  const simulation = await fetch(app.base + '/api/simulate', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ day: 1 }),
  });
  assert.equal(simulation.status, 400); // No gifts configured, never fake a reward.
  assert.equal(app.requests.length, 0);
});

test('cross-site or malformed-origin requests cannot change the calendar', async t => {
  const app = await web(t);
  for (const origin of ['https://evil.invalid', 'not-an-origin']) {
    const response = await fetch(app.base + '/api/publish', { method: 'POST', headers: { origin } });
    assert.equal(response.status, 403);
  }
  assert.equal(app.requests.length, 0);
});

test('publication is only queued, not reported as delivered; missing destination is explicit', async t => {
  const app = await web(t);
  assert.equal((await fetch(app.base + '/api/publish', { method: 'POST' })).status, 400);
  app.config.guildId = '1200000000000000001'; app.config.channelId = '1200000000000000002';
  const response = await fetch(app.base + '/api/publish', { method: 'POST' });
  assert.equal((await response.json()).status, 'queued');
  assert.equal(app.requests.length, 1);
  assert.equal(app.requests[0].status, 'queued');
});
