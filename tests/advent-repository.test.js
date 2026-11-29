const test = require('node:test');
const assert = require('node:assert/strict');
const { Repository } = require('../advent/repository');
const { defaultConfig } = require('../advent/model');

function harness({ existing = defaultConfig(), used = [], lockAvailable = true } = {}) {
  let config = structuredClone(existing), writes = 0, released = 0;
  const client = {
    async query(sql, args) {
      if (sql.includes('pg_try_advisory_lock')) return { rows: [{ locked: lockAvailable }] };
      if (sql.includes('pg_advisory_unlock')) return { rows: [] };
      if (sql.startsWith('SELECT value FROM arki_advent_config')) return { rows: [{ value: structuredClone(config) }] };
      if (sql.startsWith('SELECT DISTINCT day')) return { rows: used.map(day => ({ day })) };
      if (sql.startsWith('INSERT INTO arki_advent_config')) {
        config = JSON.parse(args[0]); writes++; return { rows: [] };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
    release() { released++; },
  };
  const pool = {
    query: async sql => {
      assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS arki_advent_config'));
      assert.ok(sql.includes('UNIQUE(year, day, guild_id, user_id)'));
      return { rows: [] };
    },
    connect: async () => client,
  };
  return { repo: new Repository(pool), get config() { return config; },
    get writes() { return writes; }, get released() { return released; } };
}

test('calendar config uses optimistic revision and commits only the next valid version', async () => {
  const h = harness();
  const next = { ...h.config, title: 'Noël Arki' };
  const result = await h.repo.saveConfig(next);
  assert.equal(result.revision, 1);
  assert.equal(h.writes, 1);
  await assert.rejects(h.repo.saveConfig(next), error => error.status === 409);
  assert.equal(h.writes, 1);
  assert.equal(h.released, 2);
});

test('gifts already opened cannot be changed, while unclaimed future days remain editable', async () => {
  const h = harness({ used: [1] });
  const changed = structuredClone(h.config);
  changed.days[0].mode = 'random';
  await assert.rejects(h.repo.saveConfig(changed), /déjà été ouvert/);
  assert.equal(h.writes, 0);
  const future = structuredClone(h.config);
  future.days[1].mode = 'random';
  await h.repo.saveConfig(future);
  assert.equal(h.writes, 1);
});

test('busy distributed lock never waits while occupying every inventory connection', async () => {
  const h = harness({ lockAvailable: false });
  await assert.rejects(h.repo.saveConfig(h.config), error => error.status === 409);
  assert.equal(h.writes, 0);
  assert.equal(h.released, 1);
});

test('database failure is explicit and releases the advisory lock connection', async () => {
  const h = harness();
  await assert.rejects(h.repo.withLock('config', async () => { throw new Error('Database failure'); }), /Database failure/);
  assert.equal(h.released, 1);
});

test('same-year guild switching with actual openings is blocked, but a new edition is allowed', async () => {
  const initial = defaultConfig(); initial.guildId = '1200000000000000001';
  const h = harness({ existing: initial, used: [1] });
  await assert.rejects(h.repo.saveConfig({ ...h.config, guildId: '1200000000000000002' }), /changer de serveur/);
  const nextYear = { ...h.config, year: h.config.year + 1 };
  await h.repo.saveConfig(nextYear);
  assert.equal(h.config.year, initial.year + 1);
});
