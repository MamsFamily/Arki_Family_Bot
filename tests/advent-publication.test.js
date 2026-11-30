const test = require('node:test');
const assert = require('node:assert/strict');
const { PermissionFlagsBits } = require('discord.js');
const { createCalendarPublisher, queueCalendarPublication } = require('../advent/publication');

const discordError = code => Object.assign(new Error('Discord fixture'), { code });

function fixture(overrides = {}) {
  const config = { guildId: 'guild', channelId: 'channel', revision: 1 };
  const state = { messageId: 'old-message', guildId: 'guild', channelId: 'channel', status: 'queued', ...overrides };
  const patches = [], edits = [], sends = [], lookups = [];
  let locked = false;
  const repo = {
    config: async () => ({ ...config }),
    publication: async () => ({ ...state }),
    updatePublication: async patch => { patches.push(patch); Object.assign(state, patch); },
    withLock: async (key, fn) => {
      assert.equal(key, 'publication');
      if (locked) throw Object.assign(new Error('busy'), { status: 409 });
      locked = true;
      try { return await fn(repo); } finally { locked = false; }
    },
  };
  const message = { id: 'old-message', edit: async body => { edits.push(body); } };
  const channel = {
    guildId: 'guild', isSendable: () => true,
    permissionsFor: () => ({ has: flags => {
      assert.deepEqual(flags, [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory]);
      return true;
    } }),
    messages: { fetch: async query => { lookups.push(query); return message; } },
    send: async body => {
      assert.equal(state.status, 'sending');
      assert.equal(state.messageId, null);
      sends.push(body);
      return { id: 'new-message' };
    },
  };
  const client = { user: { id: 'bot' }, channels: { fetch: async id => { assert.equal(id, config.channelId); return channel; } } };
  const body = { embeds: ['fixture'], files: ['image'], components: ['one-button'], allowedMentions: { parse: [] } };
  const publisher = () => createCalendarPublisher({
    repository: repo, styleVersion: 'fixture',
    now: () => new Date('2026-12-01T12:00:00Z'),
    createBody: async () => body,
  });
  return { config, state, patches, edits, sends, lookups, repo, message, channel, client, body, publisher, run: () => publisher()(client) };
}

function deleted(h) { h.channel.messages.fetch = async () => { throw discordError(10008); }; }

test('existing calendar is updated in place with a forced fetch and its single button preserved', async () => {
  const h = fixture();
  await h.run();
  assert.deepEqual(h.lookups, [{ message: 'old-message', force: true }]);
  assert.deepEqual(h.edits, [{ ...h.body, attachments: [] }]);
  assert.equal(h.state.messageId, 'old-message');
  assert.equal(h.state.status, 'published');
  assert.equal(h.sends.length, 0);
  await h.run();
  assert.equal(h.edits.length, 1, 'An unchanged published message needs no new edit');
});

test('admin request recreates a confirmed missing message once, then retains the new ID', async () => {
  const h = fixture();
  deleted(h);
  await h.run();
  assert.equal(h.sends.length, 1);
  assert.equal(h.state.status, 'published');
  assert.equal(h.state.messageId, 'new-message');
  assert.equal(h.state.previousMessageId, 'old-message');
  assert.equal(h.state.error, null);
  await h.run();
  assert.equal(h.sends.length, 1);
});

test('a message deleted between fetch and edit can also be replaced after an admin request', async () => {
  const h = fixture();
  h.message.edit = async () => { throw discordError('10008'); };
  await h.run();
  assert.equal(h.sends.length, 1);
  assert.equal(h.state.messageId, 'new-message');
});

test('automatic refresh never recreates a missing calendar without an admin request', async () => {
  const h = fixture({ status: 'published' });
  deleted(h);
  await assert.rejects(h.run, /Clique sur.*Publier/);
  assert.equal(h.sends.length, 0);
  assert.equal(h.state.messageId, 'old-message');
  assert.equal(h.state.status, 'error');
  await queueCalendarPublication(h.repo);
  await h.run();
  assert.equal(h.sends.length, 1);
});

test('10008 without effective history access cannot authorize a replacement', async () => {
  for (const permissions of [null, { has: () => false }]) {
    const h = fixture();
    deleted(h);
    h.channel.permissionsFor = () => permissions;
    await assert.rejects(h.run, /permissions.*anciens messages/);
    assert.equal(h.sends.length, 0);
    assert.equal(h.state.messageId, 'old-message');
  }
});

test('permission errors, unknown channels and failed fetches never create replacement messages', async () => {
  for (const code of [50001, 50013, 10003, 'ETIMEDOUT']) {
    const h = fixture();
    h.channel.messages.fetch = async () => { throw discordError(code); };
    await assert.rejects(h.run, error => error.code === code);
    assert.equal(h.sends.length, 0);
    assert.equal(h.state.messageId, 'old-message');
    assert.equal(h.state.error, `Discord : ${code}`);
  }
});

test('ordinary edit failure does not delete the saved ID or attempt another send', async () => {
  const h = fixture();
  h.message.edit = async () => { throw discordError(50013); };
  await assert.rejects(h.run);
  assert.equal(h.sends.length, 0);
  assert.equal(h.state.messageId, 'old-message');
});

test('moving the configured destination or receiving another guild never creates another calendar', async () => {
  for (const update of [
    h => { h.config.channelId = 'other-channel'; },
    h => { h.channel.guildId = 'other-guild'; },
  ]) {
    const h = fixture();
    update(h);
    await assert.rejects(h.run, /autre salon|inaccessible/);
    assert.equal(h.sends.length, 0);
    assert.equal(h.edits.length, 0);
  }
});

test('a replacement send timeout remains blocked across polling, restarts and admin clicks', async () => {
  const h = fixture();
  deleted(h);
  let attempts = 0;
  h.channel.send = async () => { attempts++; throw discordError('ETIMEDOUT'); };
  await assert.rejects(h.run);
  assert.equal(h.state.messageId, null);
  assert.equal(h.state.status, 'sending');
  assert.match(h.state.error, /sans confirmation/);
  await h.run();
  await h.publisher()(h.client); // New sender instance represents restart.
  await assert.rejects(queueCalendarPublication(h.repo), /sans confirmation/);
  assert.equal(attempts, 1);
});

test('a successful send with a failed publication checkpoint cannot send a duplicate', async () => {
  const h = fixture();
  deleted(h);
  const update = h.repo.updatePublication;
  h.repo.updatePublication = async patch => {
    if (patch.status === 'published') throw new Error('checkpoint unavailable');
    return update(patch);
  };
  await assert.rejects(h.run, /checkpoint/);
  assert.equal(h.sends.length, 1);
  assert.equal(h.state.status, 'sending');
  await h.publisher()(h.client);
  await assert.rejects(queueCalendarPublication(h.repo), /sans confirmation/);
  assert.equal(h.sends.length, 1);
});

test('the shared lock prevents competing workers and requests from clearing an in-flight send', async () => {
  const h = fixture();
  deleted(h);
  let release, entered;
  const started = new Promise(resolve => { entered = resolve; });
  const pending = new Promise(resolve => { release = resolve; });
  const send = h.channel.send;
  h.channel.send = async body => { entered(); await pending; return send(body); };
  const first = h.run();
  await started;
  try {
    await assert.rejects(h.run, error => error.status === 409);
    await assert.rejects(queueCalendarPublication(h.repo), error => error.status === 409);
    assert.equal(h.state.status, 'sending');
  } finally { release(); await first; }
  assert.equal(h.sends.length, 1);
  assert.equal(h.state.status, 'published');
});

test('first publication is still explicitly queued and no unrequested message is sent', async () => {
  const h = fixture({ messageId: null, status: 'error' });
  await h.run();
  assert.equal(h.sends.length, 0);
  await queueCalendarPublication(h.repo);
  await h.run();
  assert.equal(h.sends.length, 1);
  assert.equal(h.state.messageId, 'new-message');
});
