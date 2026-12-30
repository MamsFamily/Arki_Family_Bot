const test = require('node:test');
const assert = require('node:assert/strict');
const { syncDinoList, FOOTER_PREFIX } = require('../dinoPublisher');

function fakeChannel() {
  let next = 1000n;
  const store = new Map();
  const channel = { id: 'salon', failSendAt: null, sends: 0 };
  const add = (embed, extra = {}) => {
    const id = String(next++);
    const message = {
      id, author: { id: 'bot' }, components: [], embeds: [embed], ...extra,
      async edit({ embeds }) { this.embeds = embeds; },
      async delete() { store.delete(id); },
    };
    store.set(id, message);
    return message;
  };
  channel.add = add;
  channel.send = async ({ embeds }) => {
    if (++channel.sends === channel.failSendAt) throw new Error('envoi refusé');
    return add(embeds[0]);
  };
  channel.messages = {
    async fetch(arg) {
      if (typeof arg === 'string') {
        if (!store.has(arg)) throw Object.assign(new Error('Unknown Message'), { code: 10008 });
        return store.get(arg);
      }
      const all = [...store.values()].reverse().filter(m => !arg.before || BigInt(m.id) < BigInt(arg.before));
      return new Map(all.slice(0, arg.limit).map(m => [m.id, m]));
    },
  };
  channel.titles = () => [...store.values()].map(m => m.embeds[0].title);
  return channel;
}

const embed = title => ({ title, footer: { text: FOOTER_PREFIX + title } });
const section = (key, ...titles) => ({ key, embeds: (titles.length ? titles : [key]).map(embed) });

async function publish(channel, state, sections) {
  return syncDinoList({ channel, botId: 'bot', sections, stored: state.messages, pause: 0,
    save: async messages => { state.messages = messages; } });
}

test('même structure : modification sur place, aucun nouvel envoi', async () => {
  const channel = fakeChannel(), state = { messages: {} };
  await publish(channel, state, [section('A'), section('U')]);
  const before = structuredClone(state.messages);
  const result = await publish(channel, state, [section('A', 'A2'), section('U')]);
  assert.equal(result.rebuilt, false);
  assert.equal(channel.sends, 2);
  assert.deepEqual(state.messages, before);
  assert.deepEqual(channel.titles(), ['A2', 'U']);
});

test('nouvelle lettre au milieu : tout republié dans l’ordre, listes oubliées supprimées', async () => {
  const channel = fakeChannel(), state = { messages: {} };
  channel.add(embed('oubliée'));
  const menu = channel.add(embed('menu'), { components: [{}] });
  const sale = channel.add({ title: 'promo', footer: { text: "Arki' Family ─ Vente Flash ─ Rex" } });
  const other = channel.add(embed('membre'), { author: { id: 'membre' } });
  await publish(channel, state, [section('A'), section('U')]);
  const result = await publish(channel, state, [section('A'), section('B'), section('U')]);
  assert.equal(result.rebuilt, true);
  assert.deepEqual(channel.titles(), [menu, sale, other].map(m => m.embeds[0].title).concat('A', 'B', 'U'));
});

test('liste déjà désordonnée ou message disparu : remise au propre', async () => {
  const channel = fakeChannel(), state = { messages: {} };
  const z = channel.add(embed('Z')), a = channel.add(embed('A'));
  state.messages = { A: { messageId: a.id }, Z: { messageId: z.id } };
  assert.equal((await publish(channel, state, [section('A'), section('Z')])).rebuilt, true);
  assert.deepEqual(channel.titles(), ['A', 'Z']);
});

test('lettre ajoutée à la fin ou retirée : pas de republication complète', async () => {
  const channel = fakeChannel(), state = { messages: {} };
  await publish(channel, state, [section('A'), section('M')]);
  assert.equal((await publish(channel, state, [section('A'), section('M'), section('Z')])).rebuilt, false);
  assert.equal((await publish(channel, state, [section('A'), section('Z')])).rebuilt, false);
  assert.deepEqual(channel.titles(), ['A', 'Z']);
  assert.deepEqual(Object.keys(state.messages), ['A', 'Z']);
});

test('un envoi en échec conserve l’ancienne liste intacte', async () => {
  const channel = fakeChannel(), state = { messages: {} };
  await publish(channel, state, [section('A'), section('U')]);
  const before = state.messages;
  channel.failSendAt = 4;
  await assert.rejects(publish(channel, state, [section('A'), section('B'), section('U')]), /refusé/);
  assert.deepEqual(channel.titles(), ['A', 'U']);
  assert.equal(state.messages, before);
});

test('une erreur de lecture Discord ne supprime et n’envoie rien', async () => {
  const channel = fakeChannel(), state = { messages: {} };
  await publish(channel, state, [section('A')]);
  channel.messages.fetch = async () => { throw Object.assign(new Error('Missing Access'), { code: 50001 }); };
  await assert.rejects(publish(channel, state, [section('A'), section('B')]), /Missing Access/);
  assert.equal(channel.sends, 1);
  assert.deepEqual(channel.titles(), ['A']);
});
