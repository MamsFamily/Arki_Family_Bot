const test = require('node:test');
const assert = require('node:assert/strict');
const { PermissionFlagsBits } = require('discord.js');
const { createAdventTestHandler } = require('../advent/test-command');
const { defaultConfig } = require('../advent/model');

const GUILD = '1200000000000000001';
const USER = '1200000000000000002';
const ADMIN_ROLE = '1157044417526509578';

function interaction({ command = true, customId = '', user = USER, guild = GUILD, admin = 'role', day = 12, author = 'bot' } = {}) {
  const events = [], replies = [];
  const value = {
    commandName: command ? 'avent-test' : undefined, customId,
    isChatInputCommand: () => command, isButton: () => !command,
    user: { id: user }, guildId: guild, client: { user: { id: 'bot' } },
    guild: guild ? { members: { fetch: async args => {
      events.push('permission');
      assert.equal(args.force, true);
      return {
        permissions: { has: bit => admin === 'permission' && bit === PermissionFlagsBits.Administrator },
        roles: { cache: new Map(admin === 'role' ? [[ADMIN_ROLE, {}]] : admin === 'configured' ? [['custom-admin', {}]] : []) },
      };
    } } } : null,
    options: { getInteger: name => { assert.equal(name, 'jour'); return day; } },
    message: { author: { id: author } },
    deferReply: async options => { events.push('defer'); assert.equal(options.ephemeral, true); },
    editReply: async reply => { events.push('reply'); replies.push(reply); },
  };
  return { value, events, replies };
}

function setup() {
  const config = defaultConfig(new Date('2026-11-30T12:00:00Z'));
  config.guildId = GUILD; // Disabled on purpose: tests must work before launch.
  config.days[11].mode = 'random';
  config.days[11].rewards = [
    { id: 'first', label: 'Cadeau A', weight: 1, credits: [{ itemTypeId: 'diamants', quantity: 50 }], roles: ['1200000000000000003'] },
    { id: 'second', label: 'Cadeau B', weight: 1, credits: [{ itemTypeId: 'fraises', quantity: 10 }], roles: [] },
  ];
  let clock = 0, draws = 0, reads = 0;
  const renders = [];
  const handler = createAdventTestHandler({
    readConfig: async () => { reads++; return config; },
    render: async (cfg, date) => { renders.push({ cfg, date }); return Buffer.from('image'); },
    settingsSource: () => ({ serverPanel: { adminRoleIds: ['custom-admin'] } }),
    now: () => clock, rng: total => { assert.equal(total, 2); draws++; return 0; },
  });
  return { handler, config, renders, advance: time => { clock += time; }, draws: () => draws, reads: () => reads };
}

function buttonId(command) {
  return command.replies[0].components[0].toJSON().components[0].custom_id;
}

test('slash command is registered as a server-only integer day from 1 to 24', () => {
  const command = require('../commands').find(c => c.name === 'avent-test');
  assert.equal(command.dm_permission, false);
  assert.deepEqual(command.options.map(o => [o.name, o.type, o.required, o.min_value, o.max_value]), [['jour', 4, true, 1, 24]]);
});

test('admin private preview acknowledges immediately, renders the selected date and never draws or writes', async () => {
  const app = setup(), cmd = interaction();
  assert.equal(await app.handler.handle(cmd.value), true);
  assert.deepEqual(cmd.events, ['defer', 'permission', 'reply']);
  assert.equal(app.renders[0].date.toISOString(), '2026-12-12T12:00:00.000Z');
  assert.equal(app.draws(), 0);
  assert.match(cmd.replies[0].content, /SIMULATION PRIVÉE/);
  assert.match(cmd.replies[0].content, /12 décembre 2026/);
  assert.equal(cmd.replies[0].files.length, 1);
  assert.equal(cmd.replies[0].components[0].toJSON().components[0].label, 'Ouvrir la case du jour');
  assert.match(buttonId(cmd), /^advent:test:/);
  assert.deepEqual(cmd.replies[0].allowedMentions, { parse: [] });
});

test('click simulates items and roles, and repeated/concurrent clicks keep one draw without a claim', async () => {
  const app = setup(), cmd = interaction();
  const before = structuredClone(app.config);
  await app.handler.handle(cmd.value);
  const customId = buttonId(cmd);
  const clicks = Array.from({ length: 3 }, () => interaction({ command: false, customId }));
  await Promise.all(clicks.map(click => app.handler.handle(click.value)));
  assert.equal(app.draws(), 1);
  assert.equal(app.reads(), 1);
  assert.deepEqual(app.config, before);
  for (const click of clicks) {
    assert.match(click.replies[0].content, /SIMULATION — AUCUN GAIN/);
    assert.match(click.replies[0].content, /Cadeau A/);
    assert.match(click.replies[0].content, /50 × diamants/);
    assert.match(click.replies[0].content, /simulation uniquement/);
    assert.match(click.replies[0].content, /ouverture réelle reste disponible/);
    assert.deepEqual(click.replies[0].allowedMentions, { parse: [] });
  }
  assert.match(clicks[1].replies[0].content, /Même tirage/);
});

test('runtime permission checks allow the Arki admin role, configured admins and Discord administrators only', async () => {
  const app = setup();
  for (const admin of ['role', 'configured', 'permission']) {
    const cmd = interaction({ admin });
    await app.handler.handle(cmd.value);
    assert.equal(cmd.replies[0].files.length, 1);
  }
  const denied = interaction({ admin: 'none' });
  await app.handler.handle(denied.value);
  assert.match(denied.replies[0].content, /réservé aux administrateurs/);
  assert.equal(app.reads(), 3);
});

test('non-admin, other owner, other guild and forged bot message cannot open a test', async () => {
  const app = setup(), cmd = interaction();
  await app.handler.handle(cmd.value);
  const customId = buttonId(cmd);
  for (const options of [{ admin: 'none' }, { user: 'other-admin' }, { guild: 'other-guild' }, { author: 'not-bot' }]) {
    const click = interaction({ command: false, customId, ...options });
    await app.handler.handle(click.value);
    assert.match(click.replies[0].content, /réservé|ne t’appartient pas/);
  }
  assert.equal(app.draws(), 0);
});

test('test expires after 15 minutes or restart, and a fresh command allows a fresh simulation', async () => {
  const app = setup(), cmd = interaction();
  await app.handler.handle(cmd.value);
  const customId = buttonId(cmd);
  const restarted = setup(), missing = interaction({ command: false, customId });
  await restarted.handler.handle(missing.value);
  assert.match(missing.replies[0].content, /expiré/);
  app.advance(15 * 60 * 1000);
  const expired = interaction({ command: false, customId });
  await app.handler.handle(expired.value);
  assert.match(expired.replies[0].content, /expiré/);
  const fresh = interaction();
  await app.handler.handle(fresh.value);
  assert.notEqual(buttonId(fresh), customId);
});

test('invalid day, DM, wrong configured server, empty gifts and database failure fail explicitly', async () => {
  const app = setup();
  for (const options of [{ day: 0 }, { day: 25 }, { guild: null }, { guild: 'other-guild' }]) {
    const cmd = interaction(options);
    await app.handler.handle(cmd.value);
    assert.equal(cmd.replies[0].files, undefined);
    assert.match(cmd.replies[0].content, /jour|serveur/);
  }
  const empty = interaction({ day: 1 });
  await app.handler.handle(empty.value);
  const click = interaction({ command: false, customId: buttonId(empty) });
  await app.handler.handle(click.value);
  assert.match(click.replies[0].content, /pas encore configuré/);
  const broken = createAdventTestHandler({ readConfig: async () => { throw new Error('Base indisponible'); } });
  const failure = interaction();
  await broken.handle(failure.value);
  assert.equal(failure.replies[0].content, 'Base indisponible');
});

test('unrelated commands and real player buttons are not handled by the simulator', async () => {
  const app = setup(), cmd = interaction();
  cmd.value.commandName = 'roulette';
  assert.equal(await app.handler.handle(cmd.value), false);
  const real = interaction({ command: false, customId: 'advent:open:2026' });
  assert.equal(await app.handler.handle(real.value), false);
  assert.equal(app.reads(), 0);
  assert.equal(real.events.length, 0);
});
