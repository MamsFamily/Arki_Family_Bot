// Real PostgreSQL integration, in a NEW disposable local cluster. No environment
// database URL, Discord credentials or existing app data are ever used.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Pool } = require('pg');
const { Repository } = require('../advent/repository');
const { RaffleRepository } = require('../advent/raffle-repository');
const { defaultConfig, validateConfig, raffleDrawAt } = require('../advent/model');
const { createAdventService } = require('../advent/service');
const { createRaffleService } = require('../advent/raffle-service');
const { createNexusCalendar } = require('../advent/nexus');
const { createInventoryPersistence } = require('../inventoryPersistence');

const available = !spawnSync('initdb', ['--version']).error && !spawnSync('pg_ctl', ['--version']).error;
const GUILD = '1200000000000000001', USER = '1200000000000000002', OTHER = '1200000000000000003';
const CATALOG = {
  items: [{ id: 'diamants' }, { id: 'fraises' }],
  packs: [{ id: 'pack', items: [{ itemId: 'fraises', quantity: 5 }] }],
};
function configuration() {
  const config = defaultConfig(new Date('2026-11-01T12:00:00Z'));
  Object.assign(config, { enabled: true, guildId: GUILD, channelId: '1200000000000000004' });
  config.days.forEach(day => { day.rewards = [{
    id: 'ticket-noel', label: 'Ticket de Noël', weight: 1, entries: [], roles: [],
    raffle: { label: 'Le grand lot', entries: [
      { kind: 'item', itemId: 'diamants', quantity: 10 },
      { kind: 'pack', itemId: 'pack', quantity: 2 },
      { kind: 'libre', name: 'Selle Rex 450 BP', quantity: 1 },
    ] },
  }]; });
  return validateConfig(config, CATALOG);
}

test('raffles and inventory use atomic real PostgreSQL persistence in an isolated cluster', {
  skip: available ? false : 'Local PostgreSQL tools unavailable; no existing database will be used.',
  timeout: 90000,
}, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arki-raffle-pg-'));
  const data = path.join(dir, 'data');
  let pool, started = false;
  const run = (command, args) => {
    const result = spawnSync(command, args, { encoding: 'utf8', timeout: 30000 });
    assert.equal(result.status, 0, result.stderr || result.stdout || result.error?.message);
  };
  t.after(async () => {
    if (pool) await pool.end();
    if (started) spawnSync('pg_ctl', ['-D', data, '-m', 'immediate', '-w', 'stop'], { timeout: 15000, stdio: 'ignore' });
    fs.rmSync(dir, { recursive: true, force: true });
  });
  run('initdb', ['-D', data, '--auth=trust', '--no-locale', '--encoding=UTF8', '-U', 'fixture']);
  run('pg_ctl', ['-D', data, '-l', path.join(dir, 'server.log'), '-o', `-F -k ${dir} -h '' -p 55437`, '-w', 'start']);
  started = true;
  pool = new Pool({ host: dir, port: 55437, user: 'fixture', password: 'fixture', database: 'postgres', max: 10 });
  const repo = new Repository(pool);
  await repo.init();
  await pool.query('CREATE TABLE app_data(key TEXT PRIMARY KEY,value JSONB NOT NULL,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())');
  const inventory = createInventoryPersistence({ pgStore: { isPostgres: () => true, getPool: () => pool } });
  let current, announcements, rolls, failInventory, failCleanup, loseAnnouncement;
  const adapter = {
    async raffleWinnerName(_guild, id) { return id === USER ? 'Joueuse Arki' : 'Autre joueur'; },
    async announceRaffle(raffle) {
      announcements.set(raffle.id, { id: `message-${announcements.size + 1}` });
      if (loseAnnouncement) { loseAnnouncement = false; throw new Error('Lost Discord acknowledgement'); }
      return announcements.get(raffle.id);
    },
    async findRaffleAnnouncement(raffle) { return announcements.get(raffle.id) || null; },
  };
  const credit = {
    async applyInventoryCredits(...args) {
      const result = await inventory.applyInventoryCredits(...args);
      if (failInventory) { failInventory = false; throw new Error('Lost inventory acknowledgement after commit'); }
      return result.result;
    },
    async removeInventoryItems(...args) {
      if (failCleanup) { failCleanup = false; throw new Error('Temporary inventory cleanup failure'); }
      return inventory.removeInventoryItems(...args);
    },
  };
  const service = () => createAdventService({ repository: repo, inventory: credit, discord: {}, now: () => current });
  const lottery = () => createRaffleService({
    repository: repo, inventory: credit, discord: adapter, now: () => current,
    rng: () => { rolls++; return 0; },
  });
  const calendar = () => createNexusCalendar({ repository: repo, now: () => current });
  const reserve = userId => calendar().open(GUILD, userId, { year: 2026, day: current.getUTCDate() });
  const open = (userId = USER) => service().open({ year: 2026, guildId: GUILD, userId });
  const balances = async user => {
    const row = (await pool.query("SELECT value FROM app_data WHERE key='inventory_data'")).rows[0];
    return row?.value[user] || {};
  };
  const transactions = async () => (await pool.query("SELECT value FROM app_data WHERE key='inventory_transactions'")).rows[0]?.value || [];
  const summaries = () => new RaffleRepository(pool).summary(2026, GUILD);
  async function reset() {
    await pool.query('TRUNCATE arki_advent_raffle_tickets,arki_advent_raffles,arki_advent_roles,arki_advent_claims,arki_advent_config,app_data');
    current = new Date('2026-12-01T12:00:00Z');
    announcements = new Map(); rolls = 0; failInventory = false; failCleanup = false; loseAnnouncement = false;
    await repo.saveConfig(configuration());
  }

  await t.test('site then Discord retains one numbered ticket and credits the actual ticket once', async () => {
    await reset();
    const site = await reserve(USER);
    assert.equal(site.claim.reward.ticket.number, 1);
    assert.equal(site.claim.reward.ticket.drawAt, '2026-12-02T08:00:00.000Z');
    assert.deepEqual(await balances(USER), {});
    const discord = await open();
    assert.equal(discord.alreadyClaimed, true);
    assert.equal(discord.claim.reward.ticket.raffleId, site.claim.reward.ticket.raffleId);
    assert.equal((await balances(USER))[site.claim.reward.ticket.inventoryId], 1);
    assert.equal((await reserve(USER)).claim.reward.ticket.number, 1);
    assert.equal((await summaries())[0].ticket_count, 1);
    assert.equal(Number((await pool.query('SELECT COUNT(*) FROM arki_advent_raffle_tickets')).rows[0].count), 1);
  });
  await t.test('Discord then site and concurrent cross-channel openings cannot duplicate tickets', async () => {
    await reset();
    const attempts = await Promise.allSettled([open(), reserve(USER)]);
    assert.ok(attempts.some(result => result.status === 'fulfilled'));
    for (const result of attempts) if (result.status === 'rejected') assert.equal(result.reason.status, 409);
    await service().resume();
    const again = await reserve(USER);
    assert.equal(again.alreadyClaimed, true);
    assert.equal((await summaries())[0].ticket_count, 1);
    assert.equal((await balances(USER))[again.claim.reward.ticket.inventoryId], 1);
    assert.equal((await reserve(OTHER)).claim.reward.ticket.number, 2);
  });
  await t.test('a ticket insertion failure rolls back the claim, raffle and counter together', async () => {
    await reset();
    await pool.query(`CREATE FUNCTION fixture_reject_ticket() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'isolated ticket failure'; END; $$;
      CREATE TRIGGER fixture_reject BEFORE INSERT ON arki_advent_raffle_tickets
      FOR EACH ROW EXECUTE FUNCTION fixture_reject_ticket()`);
    try {
      await assert.rejects(reserve(USER), /isolated ticket failure/);
      assert.equal(await repo.findClaim(2026, 1, GUILD, USER), undefined);
      assert.equal((await summaries()).length, 0);
    } finally { await pool.query('DROP TRIGGER fixture_reject ON arki_advent_raffle_tickets; DROP FUNCTION fixture_reject_ticket()'); }
    assert.equal((await reserve(USER)).claim.reward.ticket.number, 1);
  });
  await t.test('the draw waits until exactly 09:00 Paris and persists the winning number and name', async () => {
    await reset();
    const winnerTicket = (await open()).claim.reward.ticket.inventoryId;
    const losingTicket = (await open(OTHER)).claim.reward.ticket.inventoryId;
    await inventory.applyInventoryCredits('TRANSFER', [{ itemTypeId: winnerTicket, quantity: 1 }], 'fixture', 'ticket transfer', {
      idempotencyKey: 'fixture-raffle-ticket-transfer',
    });
    await inventory.applyInventoryCredits(USER, [{ itemTypeId: 'unrelated-item', quantity: 4 }], 'fixture', 'ordinary item', {
      idempotencyKey: 'fixture-unrelated-inventory',
    });
    current = new Date('2026-12-02T07:59:59.999Z');
    await lottery().resume();
    assert.equal(rolls, 0); assert.equal(announcements.size, 0);
    current = new Date('2026-12-02T08:00:00.000Z');
    await lottery().resume();
    const [raffle] = await summaries();
    assert.equal(raffle.status, 'delivered');
    assert.equal(raffle.winner_ticket, 1);
    assert.equal(raffle.winner_user_id, USER);
    assert.equal(raffle.winner_name, 'Joueuse Arki');
    assert.equal(raffle.announcement_status, 'published');
    assert.equal(rolls, 1); assert.equal(announcements.size, 1);
    const own = await calendar().personalState(GUILD, USER), other = await calendar().personalState(GUILD, OTHER);
    assert.deepEqual(own.claims[0].reward.ticket.result, { winnerTicket: 1, winnerName: 'Joueuse Arki', isWinner: true, delivered: true });
    assert.equal(other.claims[0].reward.ticket.result.isWinner, false);
    assert.equal((await calendar().publicState(GUILD)).claims, undefined);
    assert.equal((await balances(USER))['[libre] Le grand lot'], 1);
    assert.equal((await balances(USER))[winnerTicket], undefined);
    assert.equal((await balances(OTHER))[losingTicket], undefined);
    assert.equal((await balances('TRANSFER'))[winnerTicket], undefined);
    assert.equal((await balances(USER))['unrelated-item'], 4);
    assert.equal((await balances(USER)).diamants, undefined);
    assert.equal((await balances(USER)).fraises, undefined);
    assert.equal((await transactions()).some(transaction =>
      [winnerTicket, losingTicket].includes(transaction.itemTypeId)), false);
    assert.equal((await transactions()).some(transaction => transaction.itemTypeId === 'unrelated-item'), true);
  });
  await t.test('a lost inventory response and restart cannot redraw or credit a second prize', async () => {
    await reset();
    await open();
    current = new Date('2026-12-02T08:00:00Z'); failInventory = true;
    await lottery().resume();
    assert.equal((await summaries())[0].status, 'drawn');
    assert.equal((await balances(USER))['[libre] Le grand lot'], 1);
    await lottery().resume(); await lottery().resume();
    assert.equal(rolls, 1);
    assert.equal((await balances(USER))['[libre] Le grand lot'], 1);
    assert.equal((await balances(USER))['[libre] 🎫 Ticket tombola n° 1 — Le grand lot (1/12/2026)'], undefined);
    assert.equal(announcements.size, 1);
  });
  await t.test('a cleanup failure retries ticket removal without duplicating the occasional prize', async () => {
    await reset();
    const winner = (await open()).claim.reward.ticket.inventoryId;
    const other = (await open(OTHER)).claim.reward.ticket.inventoryId;
    current = new Date('2026-12-02T08:00:00Z'); failCleanup = true;

    await lottery().resume();
    assert.equal((await summaries())[0].status, 'drawn');
    assert.equal((await balances(USER))['[libre] Le grand lot'], 1);
    assert.equal((await balances(USER))[winner], 1);
    await lottery().resume();

    assert.equal((await summaries())[0].status, 'delivered');
    assert.equal((await balances(USER))['[libre] Le grand lot'], 1);
    assert.equal((await balances(USER))[winner], undefined);
    assert.equal((await balances(OTHER))[other], undefined);
    assert.equal(rolls, 1);
  });
  await t.test('a previously delivered raffle is cleaned on restart without re-crediting its existing prize', async () => {
    await reset();
    const winner = (await open()).claim.reward.ticket.inventoryId;
    const loser = (await open(OTHER)).claim.reward.ticket.inventoryId;
    const [raffle] = await summaries();
    await inventory.applyInventoryCredits(USER, [{ itemTypeId: 'diamants', quantity: 10 }], 'legacy', 'Ancien lot livré', {
      idempotencyKey: `advent-raffle:${raffle.id}`,
    });
    await pool.query(
      `UPDATE arki_advent_raffles SET status='delivered',winner_ticket=1,winner_user_id=$2,
       winner_name='Joueuse Arki',announcement_status='published',announcement_id='existing-message'
       WHERE id=$1`,
      [raffle.id, USER],
    );
    current = new Date('2026-12-02T08:00:00Z');

    await lottery().resume();

    const [cleaned] = await summaries();
    assert.equal(cleaned.status, 'delivered');
    assert.ok(cleaned.inventory_cleaned_at);
    assert.equal((await balances(USER))[winner], undefined);
    assert.equal((await balances(OTHER))[loser], undefined);
    assert.equal((await balances(USER)).diamants, 10);
    assert.equal((await balances(USER))['[libre] Le grand lot'], undefined);
    assert.equal((await transactions()).some(tx => [winner, loser].includes(tx.itemTypeId)), false);
    assert.equal(rolls, 0);
    assert.equal(announcements.size, 0);
  });
  await t.test('a lost Discord response is recovered from the identified announcement without a second send', async () => {
    await reset();
    await open();
    current = new Date('2026-12-02T08:00:00Z'); loseAnnouncement = true;
    await lottery().resume();
    assert.equal((await summaries())[0].announcement_status, 'sending');
    assert.equal((await summaries())[0].status, 'delivered');
    await lottery().resume();
    assert.equal((await summaries())[0].announcement_status, 'published');
    assert.equal(announcements.size, 1); assert.equal(rolls, 1);
  });
  await t.test('a definitive Discord permission refusal can retry without changing the winner or prize', async () => {
    await reset();
    await open();
    current = new Date('2026-12-02T08:00:00Z');
    const announce = adapter.announceRaffle;
    let attempts = 0;
    adapter.announceRaffle = async raffle => {
      attempts++;
      if (attempts === 1) throw Object.assign(new Error('Missing permissions'), { code: 50013 });
      return announce(raffle);
    };
    try {
      await lottery().resume();
      assert.equal((await summaries())[0].announcement_status, 'pending');
      assert.equal((await summaries())[0].status, 'delivered');
      await lottery().resume();
      assert.equal((await summaries())[0].announcement_status, 'published');
      assert.equal(rolls, 1); assert.equal((await balances(USER))['[libre] Le grand lot'], 1);
    } finally { adapter.announceRaffle = announce; }
  });
  await t.test('an unconfirmed missing announcement stays blocked instead of blindly sending twice', async () => {
    await reset();
    await open();
    current = new Date('2026-12-02T08:00:00Z');
    const announce = adapter.announceRaffle;
    let attempts = 0;
    adapter.announceRaffle = async () => { attempts++; throw new Error('Uncertain send'); };
    try {
      await lottery().resume(); await lottery().resume(); await lottery().resume();
      assert.equal((await summaries())[0].announcement_status, 'sending');
      assert.equal((await summaries())[0].status, 'delivered');
      assert.equal(attempts, 1); assert.equal(rolls, 1);
      assert.equal((await balances(USER))['[libre] Le grand lot'], 1);
    } finally { adapter.announceRaffle = announce; }
  });
  await t.test('previous winners remain eligible for the next daily raffle and numbering restarts per raffle', async () => {
    await reset();
    await open();
    current = new Date('2026-12-02T08:00:00Z'); await lottery().resume();
    const second = await open();
    assert.equal(second.claim.reward.ticket.number, 1);
    current = new Date('2026-12-03T08:00:00Z'); await lottery().resume();
    assert.equal((await summaries()).filter(raffle => raffle.winner_user_id === USER).length, 2);
    assert.equal((await balances(USER))['[libre] Le grand lot'], 2);
  });
  await t.test('missed days create no tickets; the 24 December raffle draws on Christmas at 09:00 Paris', async () => {
    await reset();
    await assert.rejects(calendar().open(GUILD, USER, { year: 2026, day: 2 }), /journée a changé/);
    assert.equal((await summaries()).length, 0);
    current = new Date('2026-12-24T12:00:00Z'); await open();
    assert.equal((await summaries())[0].draw_at.toISOString(), raffleDrawAt(2026, 24));
    current = new Date('2026-12-25T08:00:00Z'); await lottery().resume();
    assert.equal((await summaries())[0].status, 'delivered');
  });
  await t.test('a stopped bot catches up one overdue draw without awarding missed calendar cases', async () => {
    await reset();
    await reserve(USER); await reserve(OTHER);
    current = new Date('2026-12-04T12:00:00Z');
    await service().resume(); await lottery().resume();
    assert.equal(rolls, 1);
    assert.equal(Number((await pool.query('SELECT COUNT(*) FROM arki_advent_claims')).rows[0].count), 2);
    assert.equal((await summaries())[0].status, 'delivered');
  });
  await t.test('draws do not overlap across workers, and an already-issued prize cannot be edited', async () => {
    await reset();
    await open();
    const config = await repo.config();
    config.days[0].rewards[0].raffle.label = 'Changed prize';
    await assert.rejects(repo.saveConfig(config), /déjà été ouvert/);
    current = new Date('2026-12-02T08:00:00Z');
    const results = await Promise.allSettled([lottery().resume(), lottery().resume()]);
    assert.ok(results.some(result => result.status === 'fulfilled'));
    assert.equal(rolls, 1); assert.equal(announcements.size, 1);
    assert.equal((await balances(USER))['[libre] Le grand lot'], 1);
  });
  await t.test('ordinary items, packs and named gifts are genuinely credited without a raffle', async () => {
    await reset();
    const config = configuration();
    config.revision = (await repo.config()).revision;
    config.days[0].rewards = [{
      ...config.days[0].rewards[0], raffle: null, entries: [
        { kind: 'item', itemId: 'diamants', quantity: 7 },
        { kind: 'pack', itemId: 'pack', quantity: 3 },
        { kind: 'libre', name: 'Cadeau spécial', quantity: 2 },
      ],
    }];
    await repo.saveConfig(validateConfig(config, CATALOG));
    await open(); await open();
    assert.deepEqual(await balances(USER), { diamants: 7, fraises: 15, '[libre] Cadeau spécial': 2 });
    assert.equal((await summaries()).length, 0);
  });
});
