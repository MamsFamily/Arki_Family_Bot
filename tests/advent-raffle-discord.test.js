const test = require('node:test');
const assert = require('node:assert/strict');
const { Collection } = require('discord.js');
const { createRaffleDiscord } = require('../advent/raffle-discord');

function fixture() {
  const sent = [], raffle = {
    id: '00000000-0000-4000-8000-000000000001', guild_id: 'guild', channel_id: 'channel',
    winner_ticket: 12, winner_user_id: 'player', winner_name: 'Joueur *Arki*',
    prize: { label: 'Pack de Noël' }, announcement_started_at: '2026-12-02T08:00:00Z',
  };
  const channel = {
    guildId: 'guild', isSendable: () => true, permissionsFor: () => ({ has: () => true }),
    send: async body => { sent.push(body); return { id: 'announcement' }; },
    messages: { fetch: async () => new Collection() },
  };
  const guild = { members: { fetch: async () => ({ displayName: 'Nom du serveur' }) } };
  const client = {
    user: { id: 'bot' }, channels: { fetch: async () => channel }, guilds: { fetch: async () => guild },
    users: { fetch: async () => ({ globalName: 'Nom Discord', username: 'discord-name' }) },
  };
  return { raffle, channel, guild, client, sent, adapter: createRaffleDiscord(client) };
}

test('raffle announcement names the number and winner, confirms inventory, and cannot mass-ping', async () => {
  const h = fixture();
  await h.adapter.announceRaffle(h.raffle);
  const body = h.sent[0], embed = body.embeds[0].toJSON();
  assert.match(embed.title, /🎫/);
  assert.match(embed.description, /ticket n° 12/);
  assert.match(embed.description, /Joueur \\\*Arki\\\*/);
  assert.match(embed.description, /Pack de Noël/);
  assert.match(embed.description, /ajouté à son inventaire/);
  assert.match(embed.description, /prochaines tombolas/);
  assert.deepEqual(body.allowedMentions, { parse: [] });
  assert.equal(body.enforceNonce, true);
  await h.adapter.announceRaffle(h.raffle);
  assert.equal(h.sent[1].nonce, body.nonce);
  assert.ok(embed.footer.text.includes(h.raffle.id));
});

test('winner names use the guild display name, or Discord name after the winner leaves', async () => {
  const h = fixture();
  assert.equal(await h.adapter.raffleWinnerName('guild', 'player'), 'Nom du serveur');
  h.guild.members.fetch = async () => { throw Object.assign(new Error('Unknown member'), { code: 10007 }); };
  assert.equal(await h.adapter.raffleWinnerName('guild', 'player'), 'Nom Discord');
  h.guild.members.fetch = async () => { throw Object.assign(new Error('No permission'), { code: 50013 }); };
  await assert.rejects(h.adapter.raffleWinnerName('guild', 'player'), error => error.code === 50013);
});

test('history recovery requires effective permissions and only accepts this bot and this draw', async () => {
  const h = fixture();
  h.channel.permissionsFor = () => ({ has: () => false });
  await assert.rejects(h.adapter.findRaffleAnnouncement(h.raffle), /historique impossible/);
  h.channel.permissionsFor = () => ({ has: () => true });
  const footer = `Tombola Avent • ${h.raffle.id}`;
  const found = { id: 'correct', author: { id: 'bot' }, embeds: [{ footer: { text: footer } }] };
  h.channel.messages.fetch = async () => new Collection([
    ['forged', { ...found, id: 'forged', author: { id: 'somebody' } }],
    ['other', { ...found, id: 'other', embeds: [{ footer: { text: 'another draw' } }] }],
    ['correct', found],
  ]);
  assert.equal((await h.adapter.findRaffleAnnouncement(h.raffle)).id, 'correct');
  assert.equal(h.sent.length, 0);
});

test('no match or incomplete history never silently resends an uncertain announcement', async () => {
  const h = fixture();
  assert.equal(await h.adapter.findRaffleAnnouncement(h.raffle), null);
  h.channel.messages.fetch = async () => new Collection(Array.from({ length: 100 }, (_, i) => [
    String(i), { id: String(i), author: { id: 'bot' }, embeds: [], createdTimestamp: Date.parse('2026-12-02T08:01:00Z') },
  ]));
  await assert.rejects(h.adapter.findRaffleAnnouncement(h.raffle), /trop volumineux/);
  assert.equal(h.sent.length, 0);
});
