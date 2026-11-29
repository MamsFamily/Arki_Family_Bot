const express = require('express');
const multer = require('multer');
const axios = require('axios');
const { PermissionsBitField } = require('discord.js');
const { repository: defaultRepository } = require('./runtime');
const { getSettings } = require('../settingsManager');
const pgStore = require('../pgStore');
const { protectedRoles, SENSITIVE_PERMISSIONS } = require('../roleButtonCommand');
const { validateConfig, chooseReward, parisDate } = require('./model');
const { normalizeBackground, renderCalendar } = require('./image');

async function catalog() {
  const [items, packs] = await Promise.all([
    pgStore.getData('inventory_item_types', null, { throwOnError: true }),
    pgStore.getData('special_packs', { packs: [] }, { throwOnError: true }),
  ]);
  if (!Array.isArray(items) || !Array.isArray(packs?.packs)) throw new Error('Catalogue des inventaires indisponible.');
  const config = await defaultRepository.config();
  const guildId = config.guildId || getSettings().guild?.guildId || '';
  let roles = [], channels = [], discordError = null;
  if (guildId && process.env.DISCORD_TOKEN) {
    try {
      const options = { headers: { Authorization: `Bot ${process.env.DISCORD_TOKEN}` }, timeout: 8000 };
      const [roleResponse, channelResponse] = await Promise.all([
        axios.get(`https://discord.com/api/v10/guilds/${guildId}/roles`, options),
        axios.get(`https://discord.com/api/v10/guilds/${guildId}/channels`, options),
      ]);
      const protectedIds = protectedRoles(getSettings());
      roles = roleResponse.data.filter(role => role.id !== guildId && !role.managed && !protectedIds.has(role.id) &&
        !SENSITIVE_PERMISSIONS.some(permission => new PermissionsBitField(BigInt(role.permissions)).has(permission)))
        .map(role => ({ id: role.id, name: role.name }));
      channels = channelResponse.data.filter(channel => [0, 5].includes(channel.type))
        .map(channel => ({ id: channel.id, name: channel.name }));
    } catch { discordError = 'Catalogue Discord indisponible ; vérifie les accès du bot au serveur.'; }
  }
  return { items, packs: packs.packs, roles, channels, guildId, discordError };
}

function createAdventRouter({ requireAdmin, repository = defaultRepository, catalogSource = catalog }) {
  const router = express.Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
  router.use(requireAdmin);
  router.use(async (req, res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      // Keep existing session authentication, plus same-origin protection for writes.
      const origin = req.get('origin');
      let validOrigin = true;
      if (origin) {
        try { validOrigin = new URL(origin).host === req.get('host'); }
        catch { validOrigin = false; }
      }
      if (!validOrigin) return res.status(403).json({ ok: false, error: 'Origine de requête non autorisée.' });
      if (req.get('sec-fetch-site') === 'cross-site') return res.status(403).json({ ok: false, error: 'Requête externe refusée.' });
    }
    try { await repository.init(); next(); }
    catch { res.status(503).json({ ok: false, error: 'Base du calendrier indisponible. Aucun cadeau ne sera distribué.' }); }
  });
  const route = fn => async (req, res) => {
    try { await fn(req, res); }
    catch (error) { res.status(error.status || 400).json({ ok: false, error: error.message }); }
  };
  router.get('/', (req, res) => res.render('advent', { initialError: null }));
  router.get('/api/state', route(async (req, res) => {
    const config = await repository.config();
    res.json({ ok: true, config, claims: await repository.history(config.year, config.guildId), publication: await repository.publication(), serverDate: parisDate() });
  }));
  router.get('/api/catalog', route(async (req, res) => res.json({ ok: true, ...await catalogSource() })));
  router.post('/api/config', route(async (req, res) => {
    const source = await catalogSource();
    const config = validateConfig(req.body?.config, source);
    const roles = config.days.flatMap(day => day.rewards.flatMap(reward => reward.roles));
    if (roles.some(id => !source.roles.some(role => role.id === id))) throw new Error('Un rôle choisi est sensible, introuvable ou le catalogue Discord est indisponible.');
    res.json({ ok: true, config: await repository.saveConfig(config) });
  }));
  router.get('/preview.png', route(async (req, res) => {
    const day = Number(req.query.day || 1);
    if (!Number.isInteger(day) || day < 1 || day > 24) throw new Error('Jour de prévisualisation invalide.');
    const config = await repository.config();
    const buffer = await renderCalendar(config, await repository.background(), new Date(Date.UTC(config.year, 11, day, 12)));
    res.type('png').send(buffer);
  }));
  router.get('/background', route(async (req, res) => {
    const buffer = await repository.background();
    if (!buffer) return res.sendStatus(404);
    res.type('jpeg').send(buffer);
  }));
  router.post('/api/background', (req, res, next) => upload.single('image')(req, res, error => {
    if (error) return res.status(400).json({ ok: false, error: 'Photo trop volumineuse ou invalide (PNG/JPEG, 5 Mo maximum).' });
    next();
  }), route(async (req, res) => {
    if (!req.file) throw new Error('Choisis une photo PNG ou JPEG.');
    await repository.setBackground(await normalizeBackground(req.file.buffer));
    res.json({ ok: true });
  }));
  router.delete('/api/background', route(async (req, res) => {
    await repository.setBackground(null);
    res.json({ ok: true });
  }));
  router.post('/api/simulate', route(async (req, res) => {
    const day = Number(req.body?.day);
    if (!Number.isInteger(day) || day < 1 || day > 24) throw new Error('Jour de test invalide.');
    const config = await repository.config();
    res.json({ ok: true, reward: chooseReward(config.days[day - 1]) });
  }));
  router.post('/api/publish', route(async (req, res) => {
    const config = await repository.config();
    if (!config.guildId || !config.channelId) throw new Error('Sauvegarde le serveur et le salon avant de publier.');
    const pub = await repository.publication();
    if (pub.status === 'sending' && !pub.messageId) throw new Error('Une publication a été engagée sans confirmation. Vérifie les journaux du bot avant de republier pour éviter un doublon.');
    await repository.updatePublication({ status: 'queued', error: null, requestedAt: new Date().toISOString() });
    res.json({ ok: true, status: 'queued' });
  }));
  return router;
}

module.exports = { createAdventRouter, catalog };
