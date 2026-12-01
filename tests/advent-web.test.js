const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const ejs = require('ejs');
const fs = require('node:fs');
const path = require('node:path');
const { createCanvas, loadImage } = require('canvas');
const { defaultConfig } = require('../advent/model');
const { renderCalendar } = require('../advent/image');
const { APPROVED_ORDER } = require('../advent/artwork');
const { createAdventRouter } = require('../advent/routes');

test('approved shuffled doors have every number exactly once in the fixed illustration order', () => {
  const order = APPROVED_ORDER;
  const ordered = Array.from({ length: 24 }, (_, i) => i + 1);
  assert.deepEqual([...order].sort((a, b) => a - b), ordered);
  assert.notDeepEqual(order, ordered);
  assert.ok(Object.isFrozen(order));
});

test('approved illustration retains its scenery as the gold highlight moves through all 24 dates', async () => {
  const config = defaultConfig(new Date('2026-11-30T12:00:00Z'));
  const base = createCanvas(1024, 768);
  const ctx = base.getContext('2d');
  ctx.drawImage(await loadImage(await renderCalendar(config, new Date('2026-11-30T12:00:00Z'))), 0, 0);
  const backgroundPixel = ctx.getImageData(100, 100, 1, 1).data;
  const previous = Buffer.from(ctx.getImageData(0, 0, 1024, 768).data);
  for (let day = 1; day <= 24; day++) {
    ctx.drawImage(await loadImage(await renderCalendar(config, new Date(Date.UTC(2026, 11, day, 12)))), 0, 0);
    assert.deepEqual(ctx.getImageData(100, 100, 1, 1).data, backgroundPixel, `Scenery changed on day ${day}`);
    const index = APPROVED_ORDER.indexOf(day);
    const x = [130, 261, 390, 518, 647, 774][index % 6];
    const y = [246, 344, 440, 536][Math.floor(index / 6)];
    const activePixel = ctx.getImageData(x + 10, y + 20, 1, 1).data;
    const offset = ((y + 20) * 1024 + x + 10) * 4;
    assert.notDeepEqual(Buffer.from(activePixel), previous.subarray(offset, offset + 4), `Door ${day} not highlighted`);
  }
});

test('custom title and edition still update the approved illustration', async () => {
  const config = defaultConfig(new Date('2026-11-30T12:00:00Z'));
  const date = new Date('2026-11-30T12:00:00Z');
  const original = await renderCalendar(config, date);
  assert.notDeepEqual(await renderCalendar({ ...config, title: 'Noël sur Arki' }, date), original);
  assert.notDeepEqual(await renderCalendar({ ...config, year: 2027 }, date), original);
});

test('calendar renders 24-case images for before, during and after Advent without a photo', async () => {
  const config = defaultConfig(new Date('2026-11-01T00:00:00Z'));
  const before = await renderCalendar(config, new Date('2026-11-01T12:00:00Z'));
  const active = await renderCalendar(config, new Date('2026-12-12T12:00:00Z'));
  const ended = await renderCalendar(config, new Date('2026-12-25T12:00:00Z'));
  const image = await loadImage(active);
  assert.equal(image.width, 1024); assert.equal(image.height, 768);
  assert.notDeepEqual(before, active);
  assert.notDeepEqual(active, ended);
});

test('retired photo endpoints cannot read, replace or delete a background', async t => {
  const app = await web(t);
  for (const [url, method] of [['/background', 'GET'], ['/api/background', 'POST'], ['/api/background', 'DELETE']]) {
    const response = await fetch(app.base + url, { method });
    assert.equal(response.status, 410);
    assert.match((await response.json()).error, /illustration Arki/);
  }
  assert.equal(app.requests.length, 0);
});

test('Dashboard EJS compiles with the real sidebar, and every JS-bound control exists', async () => {
  const file = path.join(__dirname, '../web/views/advent.ejs');
  const html = await ejs.renderFile(file, {
    initialError: null, role: 'admin', path: '/avent', discordUser: null, botUser: null,
  });
  assert.match(html, /Calendrier de l’Avent/);
  assert.match(html, /\/avent-test jour:1/);
  assert.doesNotMatch(html, /type="file"|av-bg-file|Choisir une photo/);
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
    withLock: async (_key, fn) => fn(repo),
    config: async () => config, history: async () => [], publication: async () => ({}),
    updatePublication: async patch => requests.push(patch),
    background: async () => { throw new Error('Retired background must never be read'); },
    setBackground: async () => { throw new Error('Retired background must never be written'); },
  };
  const app = express();
  app.use(express.json());
  app.use('/avent', createAdventRouter({
    requireAdmin: (req, res, next) => auth ? next() : res.status(401).json({ ok: false }),
    repository: repo, catalogSource: async () => catalog, raffleSource: async () => [],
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

test('Dashboard cannot requeue an unconfirmed send, even with a second click', async t => {
  const app = await web(t);
  app.config.guildId = '1200000000000000001'; app.config.channelId = '1200000000000000002';
  app.repo.publication = async () => ({ status: 'sending', messageId: null });
  for (let click = 0; click < 2; click++) {
    const response = await fetch(app.base + '/api/publish', { method: 'POST' });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /sans confirmation/);
  }
  assert.equal(app.requests.length, 0);
});

test('Dashboard keeps the current publication unchanged if the worker holds its lock', async t => {
  const app = await web(t);
  app.repo.withLock = async () => { throw Object.assign(new Error('Opération en cours'), { status: 409 }); };
  const response = await fetch(app.base + '/api/publish', { method: 'POST' });
  assert.equal(response.status, 409);
  assert.equal(app.requests.length, 0);
});
