const test = require('node:test');
const assert = require('node:assert/strict');
const { defaultConfig, validateConfig, chooseReward, assertToday, parisDate, midnightAfter } = require('../advent/model');
const { createAdventService } = require('../advent/service');
const { createNexusCalendar } = require('../advent/nexus');

const GUILD = '1200000000000000001';
const USER = '1200000000000000002';
const ROLE = '1200000000000000003';
const CATALOG = {
  items: [{ id: 'diamants', name: 'Diamants' }, { id: 'fraises', name: 'Fraises' }],
  packs: [{ id: 'pack-noel', name: 'Pack Noël', items: [{ itemId: 'fraises', quantity: 5 }] }],
};
const gift = (label = 'Cadeau commun') => ({
  id: label.replace(/\W/g, '') || 'gift', label, weight: 1,
  entries: [{ kind: 'item', itemId: 'diamants', quantity: 20 }], roles: [],
});
function configuration(reward = gift()) {
  const config = defaultConfig(new Date('2026-11-01T00:00:00Z'));
  Object.assign(config, { enabled: true, guildId: GUILD, channelId: '1200000000000000004' });
  config.days.forEach(day => { day.rewards = [structuredClone(reward)]; });
  return validateConfig(config, CATALOG);
}

function harness(config = configuration()) {
  const claims = [], grants = [], receipts = new Map(), balances = new Map();
  const roles = new Set(), adds = [], removes = [];
  let current = new Date('2026-12-01T10:00:00Z'), locked = false, attempts = 0;
  let inventoryFailure = null, claimFailure = false, roleStatusFailure = false, removeFailure = false;
  let forbiddenRole = false;
  const same = (row, guild, user, role) => row.guild_id === guild && row.user_id === user && row.role_id === role;
  const repo = {
    init: async () => {},
    async withLock(key, callback) {
      if (locked) throw Object.assign(new Error('Opération en cours'), { status: 409 });
      locked = true;
      try { return await callback(repo); } finally { locked = false; }
    },
    config: async () => config,
    findClaim: async (year, day, guild, user) => claims.find(row => row.year === year && row.day === day && row.guild_id === guild && row.user_id === user),
    playerClaims: async (year, guild, user) => claims.filter(row => row.year === year && row.guild_id === guild && row.user_id === user),
    insertClaim: async claim => {
      const row = { ...structuredClone(claim), status: 'pending', created_at: current.toISOString() };
      claims.push(row); return row;
    },
    claimStatus: async (id, status, error = null) => {
      if (claimFailure && status === 'delivered') { claimFailure = false; throw new Error('Write interrupted'); }
      Object.assign(claims.find(row => row.id === id), { status, error });
    },
    role: async (claim, role) => grants.find(row => row.claim_id === claim && row.role_id === role),
    insertRole: async (claim, role, owned, expires) => {
      const row = { claim_id: claim.id, role_id: role, guild_id: claim.guild_id, user_id: claim.user_id,
        owned_before: owned, expires_at: expires, status: 'pending' };
      grants.push(row); return row;
    },
    roleStatus: async (claim, role, status, error = null) => {
      if (roleStatusFailure && status === 'active') { roleStatusFailure = false; throw new Error('Status write interrupted'); }
      Object.assign(grants.find(row => row.claim_id === claim && row.role_id === role), { status, error });
    },
    pending: async () => claims.filter(row => row.status === 'pending'),
    expiring: async now => grants.filter(row => ['active', 'pending'].includes(row.status) && new Date(row.expires_at) <= now),
    expiredRole: async (guild, user, role, now) => grants.filter(row => same(row, guild, user, role) &&
      ['active', 'pending'].includes(row.status) && new Date(row.expires_at) <= now),
    activeRole: async (guild, user, role, now) => grants.find(row => same(row, guild, user, role) &&
      ['active', 'pending'].includes(row.status) && new Date(row.expires_at) > now),
  };
  const inventory = {
    async applyInventoryCredits(user, credits, actor, reason, { idempotencyKey }) {
      attempts++;
      if (inventoryFailure === 'before') throw new Error('Inventory unavailable');
      if (!receipts.has(idempotencyKey)) {
        receipts.set(idempotencyKey, structuredClone(credits));
        for (const credit of credits) {
          const key = `${user}:${credit.itemTypeId}`;
          balances.set(key, (balances.get(key) || 0) + credit.quantity);
        }
      }
      if (inventoryFailure === 'after') { inventoryFailure = null; throw new Error('Lost response after commit'); }
      return { transactions: credits };
    },
  };
  const discord = {
    validateRole: async () => { if (forbiddenRole) throw new Error('Sensitive role'); },
    hasRole: async (guild, user, role) => roles.has(`${user}:${role}`),
    addRole: async (guild, user, role) => { adds.push([user, role]); roles.add(`${user}:${role}`); },
    removeRole: async (guild, user, role) => {
      if (removeFailure) throw new Error('Missing permission');
      removes.push([user, role]); roles.delete(`${user}:${role}`);
    },
  };
  let rolls = 0;
  const deps = { repository: repo, inventory, discord, now: () => current,
    rng: () => { rolls++; return 0; } };
  let service = createAdventService(deps);
  return {
    config, claims, grants, receipts, balances, roles, adds, removes, repo,
    open: (user = USER, overrides = {}) => service.open({ year: 2026, guildId: GUILD, userId: user, ...overrides }),
    reserve: (user = USER, overrides = {}) => service.reserve({ year: 2026, guildId: GUILD, userId: user, ...overrides }),
    calendar: () => createNexusCalendar({ repository: repo, now: () => current }),
    resume: () => service.resume(),
    date: value => { current = new Date(value); },
    restart: () => { service = createAdventService(deps); },
    failInventory: value => { inventoryFailure = value; },
    failClaimStatus: () => { claimFailure = true; },
    failRoleStatus: () => { roleStatusFailure = true; },
    failRemove: value => { removeFailure = value; },
    forbidRole: () => { forbiddenRole = true; },
    get attempts() { return attempts; }, get rolls() { return rolls; },
  };
}

test('Nexus reserves the same opening as Discord without delivering, rerolling or creating a second gift', async () => {
  const config = configuration();
  config.days[0].mode = 'random';
  config.days[0].rewards.push({ ...structuredClone(config.days[0].rewards[0]), id: 'second', label: 'Second gift' });
  const h = harness(config);
  const reserved = await h.reserve(USER, { expectedDay: 1 });
  assert.equal(reserved.claim.status, 'pending');
  assert.equal(h.attempts, 0);
  assert.equal(h.rolls, 1);
  const discord = await h.open();
  assert.equal(discord.alreadyClaimed, true);
  assert.equal(discord.claim.id, reserved.claim.id);
  assert.deepEqual(discord.claim.reward, reserved.claim.reward);
  assert.equal(h.claims.length, 1);
  assert.equal(h.rolls, 1);
  assert.equal(h.attempts, 1);
  assert.equal(h.balances.get(`${USER}:diamants`), 20);
  const retried = await h.reserve();
  assert.equal(retried.alreadyClaimed, true);
  assert.equal(retried.claim.status, 'delivered');
  assert.equal(h.attempts, 1);
});

test('Discord first blocks a second Nexus gift and simultaneous cross-channel requests cannot duplicate a claim', async () => {
  const h = harness();
  const results = await Promise.allSettled([h.open(), h.reserve()]);
  assert.equal(h.claims.length, 1);
  assert.equal(h.balances.get(`${USER}:diamants`), 20);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  const siteRetry = await h.reserve();
  assert.equal(siteRetry.alreadyClaimed, true);
  assert.equal(siteRetry.claim.status, 'delivered');
  assert.equal(h.attempts, 1);
});

test('site-first opening survives a bot restart and background delivery credits exactly once', async () => {
  const h = harness();
  await h.reserve();
  h.restart();
  await h.resume();
  await h.resume();
  assert.equal(h.claims.length, 1);
  assert.equal(h.claims[0].status, 'delivered');
  assert.equal(h.attempts, 1);
  assert.equal(h.balances.get(`${USER}:diamants`), 20);
});

test('a stale Nexus tab cannot consume the next day and missed-day reservations are prohibited', async () => {
  const h = harness();
  h.date('2026-12-02T00:10:00+01:00');
  await assert.rejects(h.reserve(USER, { expectedDay: 1 }), /journée a changé/);
  await assert.rejects(h.calendar().open(GUILD, USER, { year: 2026, day: 1 }), /journée a changé/);
  assert.equal(h.claims.length, 0);
  const result = await h.calendar().open(GUILD, USER, { year: 2026, day: 2 });
  assert.equal(result.claim.day, 2);
  assert.equal(result.claim.status, 'pending');
  assert.equal(h.attempts, 0);
});

test('calendar public state reveals no rewards and personal state is scoped to the authenticated actor', async () => {
  const h = harness(), calendar = h.calendar();
  await h.open('1200000000000000009');
  await h.reserve();
  const publicState = await calendar.publicState(GUILD);
  assert.equal(publicState.days.length, 24);
  assert.equal(publicState.days[0].state, 'today');
  assert.equal(publicState.canOpenToday, true);
  assert.equal(publicState.claims, undefined);
  assert.doesNotMatch(JSON.stringify(publicState), /Cadeau commun|diamants|credits|weight/);
  const own = await calendar.personalState(GUILD, USER);
  assert.equal(own.discordUserId, USER);
  assert.equal(own.claims.length, 1);
  assert.equal(own.claims[0].status, 'pending');
  assert.equal(own.claims[0].reward.label, 'Cadeau commun');
  assert.equal(own.claims[0].reward.weight, undefined);
  assert.equal(own.claims[0].reward.entries, undefined);
  await assert.rejects(calendar.publicState('1200000000000000099'), /pas configuré/);
});

test('Nexus never reserves a gift outside the calendar period or when disabled', async () => {
  const h = harness(), calendar = h.calendar();
  h.date('2026-11-30T12:00:00Z');
  assert.equal((await calendar.publicState(GUILD)).canOpenToday, false);
  await assert.rejects(calendar.open(GUILD, USER, { year: 2026, day: 1 }), /uniquement/);
  h.date('2026-12-01T12:00:00Z');
  h.config.enabled = false;
  await assert.rejects(calendar.open(GUILD, USER, { year: 2026, day: 1 }), /pas activé/);
  assert.equal(h.claims.length, 0);
});

test('Paris midnight controls December eligibility and role expiry, not UTC midnight', () => {
  assert.deepEqual(parisDate(new Date('2026-11-30T23:00:00Z')), { year: 2026, month: 12, day: 1 });
  assert.equal(midnightAfter(2026, 1), '2026-12-01T23:00:00.000Z');
  assert.equal(midnightAfter(2026, 24), '2026-12-24T23:00:00.000Z');
  const config = configuration();
  assert.throws(() => assertToday(config, 2026, new Date('2026-11-30T22:59:59Z')), /uniquement/);
  assert.equal(assertToday(config, 2026, new Date('2026-12-24T22:59:59Z')).day, 24);
  assert.throws(() => assertToday(config, 2026, new Date('2026-12-24T23:00:00Z')), /uniquement/);
  assert.throws(() => assertToday(config, 2025, new Date('2026-12-01T12:00:00Z')), /uniquement/);
});

test('common gifts are identical for everyone; independent draws respect exact weighted boundaries', () => {
  const common = configuration().days[0];
  assert.deepEqual(chooseReward(common), chooseReward(common));
  const day = { mode: 'random', rewards: [{ label: 'A', weight: 1 }, { label: 'B', weight: 3 }] };
  assert.equal(chooseReward(day, () => 0).label, 'A');
  assert.equal(chooseReward(day, () => 1).label, 'B');
  assert.equal(chooseReward(day, () => 3).label, 'B');
  assert.throws(() => chooseReward(day, () => 4), /invalide/);
});

test('all catalogue items, occasional items and pack contents compile into one atomic credit bundle', () => {
  const reward = gift();
  reward.entries.push({ kind: 'libre', name: 'Surprise du Père Noël', quantity: 2 },
    { kind: 'pack', itemId: 'pack-noel', quantity: 3 }, { kind: 'item', itemId: 'fraises', quantity: 1 });
  const config = configuration(reward);
  assert.deepEqual(config.days[0].rewards[0].credits, [
    { itemTypeId: 'diamants', quantity: 20 }, { itemTypeId: '[libre] Surprise du Père Noël', quantity: 2 },
    { itemTypeId: 'fraises', quantity: 16 },
  ]);
});

test('draft days may be empty, but malformed and impossible gifts are rejected', () => {
  const config = defaultConfig();
  assert.equal(validateConfig(config, CATALOG).days.length, 24);
  for (const mutate of [
    c => { c.days[0].day = 2; },
    c => { c.days[0].mode = 'random'; c.days[0].rewards = [gift()]; },
    c => { c.days[0].rewards = [{ ...gift(), weight: -1 }]; },
    c => { c.days[0].rewards = [{ ...gift(), entries: [] }]; },
    c => { c.days[0].rewards = [{ ...gift(), entries: [{ kind: 'item', itemId: 'missing', quantity: 1 }] }]; },
    c => { c.days[0].rewards = [{ ...gift(), entries: [{ kind: 'libre', name: ' ', quantity: 1 }] }]; },
  ]) {
    const draft = structuredClone(config); mutate(draft);
    assert.throws(() => validateConfig(draft, CATALOG));
  }
});

test('one opening per player/day survives restart and retries without double credits', async () => {
  const h = harness();
  assert.equal((await h.open()).alreadyClaimed, false);
  h.restart();
  assert.equal((await h.open()).alreadyClaimed, true);
  assert.equal(h.claims.length, 1);
  assert.equal(h.balances.get(`${USER}:diamants`), 20);
  assert.equal(h.attempts, 1);
});

test('missed days are never created or backfilled; tomorrow is a distinct opening', async () => {
  const h = harness();
  h.date('2026-12-03T12:00:00Z');
  await h.resume();
  assert.equal(h.claims.length, 0);
  await h.open();
  assert.deepEqual(h.claims.map(c => c.day), [3]);
  h.date('2026-12-04T12:00:00Z');
  await h.open();
  assert.deepEqual(h.claims.map(c => c.day), [3, 4]);
});

test('wrong server, disabled calendar, wrong year and non-December openings never create claims', async () => {
  const h = harness();
  await assert.rejects(h.open(USER, { guildId: '1200000000000000099' }), /autre serveur/);
  await assert.rejects(h.open(USER, { year: 2025 }), /uniquement/);
  h.config.enabled = false;
  await assert.rejects(h.open(), /activé/);
  h.config.enabled = true;
  h.date('2027-01-01T12:00:00Z');
  await assert.rejects(h.open(), /uniquement/);
  assert.equal(h.claims.length, 0);
});

test('an unconfigured day never consumes the player opening', async () => {
  const h = harness(); h.config.days[0].rewards = [];
  await assert.rejects(h.open(), /configuré/);
  assert.equal(h.claims.length, 0);
});

test('a lost inventory acknowledgement is resumed without duplicate credit or reroll', async () => {
  const config = configuration();
  config.days[0] = { day: 1, mode: 'random', rewards: [config.days[0].rewards[0], { ...config.days[0].rewards[0], label: 'Other' }] };
  const h = harness(config);
  h.failInventory('after');
  await assert.rejects(h.open(), /enregistrée/);
  assert.equal(h.claims[0].status, 'pending');
  h.restart();
  await h.resume();
  assert.equal(h.claims[0].status, 'delivered');
  assert.equal(h.rolls, 1);
  assert.equal(h.balances.get(`${USER}:diamants`), 20);
});

test('recorded delivery survives final status failure without doubling inventory', async () => {
  const h = harness(); h.failClaimStatus();
  await assert.rejects(h.open(), /incomplète/);
  await h.resume();
  assert.equal(h.balances.get(`${USER}:diamants`), 20);
  assert.equal(h.claims[0].status, 'delivered');
});

test('only one concurrent click can create or credit an opening', async () => {
  const h = harness();
  const results = await Promise.allSettled([h.open(), h.open()]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(h.claims.length, 1);
  assert.equal(h.balances.get(`${USER}:diamants`), 20);
});

test('separate players receive their own gifts', async () => {
  const h = harness();
  await h.open();
  await h.open('1200000000000000005');
  assert.equal(h.claims.length, 2);
  assert.equal(h.receipts.size, 2);
});

test('a temporary gift role is removed at Paris midnight, including after a restart', async () => {
  const reward = gift(); reward.roles = [ROLE];
  const h = harness(configuration(reward));
  await h.open();
  assert.equal(h.roles.has(`${USER}:${ROLE}`), true);
  h.date('2026-12-01T23:00:00Z'); h.restart();
  await h.resume();
  assert.equal(h.roles.has(`${USER}:${ROLE}`), false);
  assert.equal(h.grants[0].status, 'expired');
});

test('a role owned before the gift is never removed', async () => {
  const reward = gift(); reward.roles = [ROLE];
  const h = harness(configuration(reward)); h.roles.add(`${USER}:${ROLE}`);
  await h.open();
  assert.equal(h.grants[0].owned_before, true);
  assert.equal(h.adds.length, 0);
  h.date('2026-12-02T01:00:00Z');
  await h.resume();
  assert.equal(h.removes.length, 0);
  assert.equal(h.roles.has(`${USER}:${ROLE}`), true);
});

test('role grant baseline survives crash after Discord success but before status persistence', async () => {
  const reward = gift(); reward.roles = [ROLE];
  const h = harness(configuration(reward)); h.failRoleStatus();
  await assert.rejects(h.open(), /enregistrée/);
  assert.equal(h.grants[0].owned_before, false);
  assert.equal(h.roles.has(`${USER}:${ROLE}`), true);
  h.restart(); await h.resume();
  assert.equal(h.grants[0].owned_before, false);
  h.date('2026-12-02T00:00:00Z'); await h.resume();
  assert.equal(h.roles.has(`${USER}:${ROLE}`), false);
  assert.equal(h.balances.get(`${USER}:diamants`), 20);
});

test('failed role removal is recorded and retried, without distributing any new gift', async () => {
  const reward = gift(); reward.roles = [ROLE];
  const h = harness(configuration(reward)); await h.open();
  h.date('2026-12-02T00:00:00Z'); h.failRemove(true);
  await h.resume();
  assert.equal(h.grants[0].status, 'active');
  assert.match(h.grants[0].error, /permission/);
  h.failRemove(false); await h.resume();
  assert.equal(h.grants[0].status, 'expired');
  assert.equal(h.claims.length, 1);
});

test('yesterday role is cleaned up before recording today role ownership', async () => {
  const reward = gift(); reward.roles = [ROLE];
  const h = harness(configuration(reward)); await h.open();
  h.date('2026-12-02T10:00:00Z');
  await h.open();
  assert.equal(h.grants[0].status, 'expired');
  assert.equal(h.grants[1].owned_before, false);
  h.date('2026-12-03T01:00:00Z'); await h.resume();
  assert.equal(h.roles.has(`${USER}:${ROLE}`), false);
});

test('recovery can finish an actual recorded gift but never grant its expired role', async () => {
  const reward = gift(); reward.roles = [ROLE];
  const h = harness(configuration(reward)); h.failInventory('before');
  await assert.rejects(h.open(), /enregistrée/);
  h.date('2026-12-02T10:00:00Z'); h.failInventory(null);
  await h.resume();
  assert.equal(h.claims[0].status, 'delivered');
  assert.equal(h.adds.length, 0);
  assert.equal(h.balances.get(`${USER}:diamants`), 20);
  assert.equal(h.claims.length, 1);
});

test('sensitive roles fail explicitly while inventory retries remain idempotent', async () => {
  const reward = gift(); reward.roles = [ROLE];
  const h = harness(configuration(reward)); h.forbidRole();
  await assert.rejects(h.open(), /incomplète/);
  await h.resume();
  assert.equal(h.claims[0].status, 'pending');
  assert.equal(h.balances.get(`${USER}:diamants`), 20);
  assert.equal(h.adds.length, 0);
});
