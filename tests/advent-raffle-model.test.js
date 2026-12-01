const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { defaultConfig, validateConfig, raffleDrawAt } = require('../advent/model');

const catalog = {
  items: [{ id: 'diamants' }],
  packs: [{ id: 'pack', items: [{ itemId: 'diamants', quantity: 4 }] }],
};
function config() {
  const value = defaultConfig(new Date('2026-11-01T12:00:00Z'));
  value.days[0].rewards = [{
    id: 'gift', label: 'Ticket', entries: [], roles: [], weight: 1,
    raffle: { label: 'Grand lot', entries: [{ kind: 'pack', itemId: 'pack', quantity: 3 }] },
  }];
  return value;
}

test('ticket-only gifts compile an inventory prize without granting it to every participant', () => {
  const reward = validateConfig(config(), catalog).days[0].rewards[0];
  assert.deepEqual(reward.credits, []);
  assert.deepEqual(reward.raffle.credits, [{ itemTypeId: 'diamants', quantity: 12 }]);
});

test('forged prize credits or ticket numbers are never trusted', () => {
  const value = config();
  value.days[0].rewards[0].ticket = { number: 999 };
  value.days[0].rewards[0].raffle.credits = [{ itemTypeId: 'diamants', quantity: 999999 }];
  const reward = validateConfig(value, catalog).days[0].rewards[0];
  assert.equal(reward.ticket, undefined);
  assert.equal(reward.raffle.credits[0].quantity, 12);
});

test('invalid, empty and nested raffle prizes cannot be saved', () => {
  for (const change of [
    raffle => { raffle.label = ''; },
    raffle => { raffle.entries = []; },
    raffle => { raffle.entries[0].itemId = 'missing'; },
    raffle => { raffle.entries[0].quantity = 0; },
    raffle => { raffle.raffle = {}; },
  ]) {
    const value = config(); change(value.days[0].rewards[0].raffle);
    assert.throws(() => validateConfig(value, catalog));
  }
});

test('every daily draw is the following December morning at exactly 09:00 in Paris', () => {
  for (let day = 1; day <= 24; day++) {
    const date = new Date(raffleDrawAt(2026, day));
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Paris', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hour12: false,
    }).formatToParts(date);
    const part = type => Number(parts.find(value => value.type === type).value);
    assert.equal(part('day'), day + 1); assert.equal(part('hour'), 9);
    assert.equal(part('month'), 12); assert.equal(part('year'), 2026);
  }
});

test('Dashboard normalization retains configured raffle prizes and accepts ticket-only days', () => {
  // Exercise the actual standalone frontend functions, not a second implementation.
  const source = fs.readFileSync(require.resolve('../web/public/js/advent.js'), 'utf8');
  const start = source.indexOf('  function normalize(cfg)');
  const end = source.indexOf('  /* ---------- general ---------- */', start);
  assert.ok(start > 0 && end > start);
  const scope = { uid: () => 'fixture', Date };
  vm.createContext(scope);
  vm.runInContext(source.slice(start, end), scope);
  const normalized = scope.normalize(config());
  assert.equal(normalized.days[0].rewards[0].raffle.label, 'Grand lot');
  assert.equal(normalized.days[0].rewards[0].raffle.entries[0].itemId, 'pack');
  assert.equal(scope.dayIssue(normalized.days[0]), null);
  normalized.days[0].rewards[0].raffle.label = '';
  assert.match(scope.dayIssue(normalized.days[0]), /pas de nom/);
});
