const { randomInt, randomUUID } = require('node:crypto');

const TIME_ZONE = 'Europe/Paris';
const DISCORD_ID = /^\d{17,20}$/;

function parisDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE, year: 'numeric', month: 'numeric', day: 'numeric',
  }).formatToParts(date);
  const get = name => Number(parts.find(part => part.type === name).value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

function midnightAfter(year, day) {
  // All 24 Advent days are in December (CET, UTC+1), including Christmas Eve.
  return new Date(Date.UTC(year, 11, day + 1) - 3600000).toISOString();
}

function raffleDrawAt(year, day) {
  // Advent and its next-day draws are in December, when Paris is UTC+1.
  return new Date(Date.UTC(year, 11, day + 1, 8)).toISOString();
}

function defaultConfig(date = new Date()) {
  return {
    revision: 0, year: parisDate(date).year, enabled: false, guildId: '', channelId: '',
    title: 'Le calendrier de l’Avent Arki',
    message: 'Du 1er au 24 décembre, ouvre la case du jour et découvre ton cadeau ! Une case manquée est perdue.',
    days: Array.from({ length: 24 }, (_, i) => ({ day: i + 1, mode: 'common', rewards: [] })),
  };
}

function integer(value, min, max, label) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < min || n > max) throw new Error(`${label} invalide (${min} à ${max}).`);
  return n;
}

function text(value, max, label, required = true) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) {
    throw new Error(`${label} invalide.`);
  }
  return value.trim();
}

function compileReward(reward, catalog) {
  const credits = new Map();
  const add = (id, quantity) => {
    const total = (credits.get(id) || 0) + quantity;
    if (!Number.isSafeInteger(total) || total > 1e12) throw new Error('Quantité cumulée trop élevée.');
    credits.set(id, total);
  };
  if (!Array.isArray(reward.entries) || reward.entries.length > 50 ||
      !Array.isArray(reward.roles) || reward.roles.length > 10) throw new Error('Contenu du cadeau invalide.');
  const entries = reward.entries.map(entry => {
    const quantity = integer(entry.quantity, 1, 1e9, 'Quantité');
    if (entry.kind === 'libre') {
      const name = text(entry.name, 100, 'Nom de l’item occasionnel');
      add(`[libre] ${name}`, quantity);
      return { kind: 'libre', name, quantity };
    }
    if (entry.kind === 'item') {
      const item = catalog.items.find(item => item.id === entry.itemId);
      if (!item) throw new Error(`Objet d’inventaire inconnu : ${entry.itemId || '(vide)'}.`);
      add(item.id, quantity);
      return { kind: 'item', itemId: item.id, quantity };
    }
    if (entry.kind === 'pack') {
      const pack = catalog.packs.find(pack => pack.id === entry.itemId);
      if (!pack?.items?.length) throw new Error('Pack spécial vide ou introuvable.');
      for (const item of pack.items) {
        if (!catalog.items.some(type => type.id === item.itemId)) throw new Error('Le pack contient un objet inconnu.');
        add(item.itemId, integer(item.quantity, 1, 1e9, 'Quantité du pack') * quantity);
      }
      return { kind: 'pack', itemId: pack.id, quantity };
    }
    throw new Error('Type de cadeau inconnu.');
  });
  const roles = [...new Set(reward.roles.map(id => {
    if (typeof id !== 'string' || !DISCORD_ID.test(id)) throw new Error('Identifiant du rôle invalide.');
    return id;
  }))];
  let raffle;
  if (reward.raffle != null) {
    if (typeof reward.raffle !== 'object' || reward.raffle.raffle) throw new Error('Lot de tombola invalide.');
    const prize = compileReward({
      id: 'prize', label: reward.raffle.label, entries: reward.raffle.entries, roles: [], weight: 1,
    }, catalog);
    if (!prize.credits.length) throw new Error('Le lot de tombola doit contenir des objets d’inventaire.');
    raffle = { label: prize.label, entries: prize.entries, credits: prize.credits };
  }
  if (!credits.size && !roles.length && !raffle) throw new Error('Chaque cadeau doit contenir au moins un objet, un rôle ou un ticket de tombola.');
  return {
    id: typeof reward.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(reward.id) ? reward.id : randomUUID(),
    label: text(reward.label, 150, 'Nom du cadeau'),
    weight: integer(reward.weight ?? 1, 1, 1000000, 'Poids du tirage'),
    entries, roles, credits: [...credits].map(([itemTypeId, quantity]) => ({ itemTypeId, quantity })),
    ...(raffle ? { raffle } : {}),
  };
}

function validateConfig(input, catalog) {
  if (!input || typeof input !== 'object') throw new Error('Configuration manquante.');
  const config = {
    revision: integer(input.revision, 0, 1e9, 'Version'),
    year: integer(input.year, 2026, 2200, 'Année'),
    enabled: input.enabled === true,
    guildId: String(input.guildId || ''), channelId: String(input.channelId || ''),
    title: text(input.title, 150, 'Titre'), message: text(input.message || '', 1500, 'Message', false),
  };
  for (const id of [config.guildId, config.channelId]) {
    if (id && !DISCORD_ID.test(id)) throw new Error('Identifiant du serveur ou du salon invalide.');
  }
  if (config.enabled && (!config.guildId || !config.channelId)) throw new Error('Serveur et salon requis pour activer le calendrier.');
  if (!Array.isArray(input.days) || input.days.length !== 24) throw new Error('Le calendrier doit contenir exactement 24 journées.');
  const seen = new Set();
  config.days = input.days.map(day => {
    const number = integer(day.day, 1, 24, 'Jour');
    if (seen.has(number)) throw new Error('Journée en double.');
    seen.add(number);
    if (!['common', 'random'].includes(day.mode) || !Array.isArray(day.rewards) || day.rewards.length > 20) {
      throw new Error(`Configuration du jour ${number} invalide.`);
    }
    if (day.rewards.length && (day.mode === 'common' ? day.rewards.length !== 1 : day.rewards.length < 2)) {
      throw new Error(`Jour ${number} : un cadeau commun, ou au moins deux cadeaux pour un tirage individuel.`);
    }
    const rewards = day.rewards.map(reward => compileReward(reward, catalog));
    if (new Set(rewards.map(reward => reward.id)).size !== rewards.length) throw new Error(`Jour ${number} : identifiants de cadeaux en double.`);
    return { day: number, mode: day.mode, rewards };
  }).sort((a, b) => a.day - b.day);
  return config;
}

function chooseReward(day, rng = randomInt) {
  if (!day?.rewards?.length) throw new Error('Le cadeau de cette journée n’est pas encore configuré.');
  if (day.mode === 'common') return structuredClone(day.rewards[0]);
  const total = day.rewards.reduce((sum, reward) => sum + reward.weight, 0);
  const roll = rng(total);
  if (!Number.isInteger(roll) || roll < 0 || roll >= total) throw new Error('Tirage invalide.');
  let edge = 0;
  for (const reward of day.rewards) {
    edge += reward.weight;
    if (roll < edge) return structuredClone(reward);
  }
  throw new Error('Tirage impossible.');
}

function assertToday(config, expectedYear, date = new Date()) {
  const today = parisDate(date);
  if (!config.enabled) throw new Error('Le calendrier n’est pas activé.');
  if (config.year !== expectedYear || today.year !== config.year || today.month !== 12 || today.day > 24) {
    throw new Error('Les cases s’ouvrent uniquement du 1er au 24 décembre de l’année du calendrier. Les jours manqués sont perdus.');
  }
  return today;
}

module.exports = { TIME_ZONE, DISCORD_ID, parisDate, midnightAfter, raffleDrawAt, defaultConfig, validateConfig, chooseReward, assertToday };
