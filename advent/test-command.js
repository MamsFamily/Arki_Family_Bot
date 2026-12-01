const { randomUUID } = require('node:crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const { renderCalendar } = require('./image');
const { chooseReward } = require('./model');
const { getSettings } = require('../settingsManager');

const ADMIN_ROLE_ID = '1157044417526509578';
const PREFIX = 'advent:test:';
const TTL = 15 * 60 * 1000;

// Deliberately receives no delivery/inventory/claim-writing dependency. This
// sandbox can render and draw rewards, but cannot distribute or consume them.
function createAdventTestHandler({ readConfig, render = renderCalendar, settingsSource = getSettings, now = Date.now, rng }) {
  const sessions = new Map();

  async function assertAdmin(interaction) {
    if (!interaction.guildId || !interaction.guild) throw new Error('Utilise cette commande sur le serveur Discord, pas en message privé.');
    const actor = await interaction.guild.members.fetch({ user: interaction.user.id, force: true });
    const admins = new Set([ADMIN_ROLE_ID, ...(settingsSource().serverPanel?.adminRoleIds || [])]);
    if (!actor.permissions.has(PermissionFlagsBits.Administrator) && ![...admins].some(id => actor.roles.cache.has(id))) {
      throw new Error('Ce test est réservé aux administrateurs.');
    }
  }

  function prune() {
    for (const [id, session] of sessions) if (session.expires <= now()) sessions.delete(id);
  }

  async function preview(interaction) {
    const day = interaction.options.getInteger('jour', true);
    if (!Number.isInteger(day) || day < 1 || day > 24) throw new Error('Choisis un jour entre 1 et 24.');
    const config = await readConfig();
    if (config.guildId && config.guildId !== interaction.guildId) throw new Error('Ce calendrier appartient à un autre serveur.');
    const image = await render(config, new Date(Date.UTC(config.year, 11, day, 12)));
    prune();
    while (sessions.size >= 100) sessions.delete(sessions.keys().next().value);
    const id = randomUUID();
    sessions.set(id, {
      owner: interaction.user.id, guild: interaction.guildId, day, year: config.year,
      gift: structuredClone(config.days[day - 1]), result: null, expires: now() + TTL,
    });
    try {
      await interaction.editReply({
        content: `**SIMULATION PRIVÉE — ${day} décembre ${config.year}**\nAucun objet ni rôle attribué. Ton ouverture réelle ne sera pas consommée.`,
        embeds: [new EmbedBuilder().setTitle(config.title).setDescription(config.message || 'Ouvre la case du jour.')
          .setImage('attachment://calendrier-avent-test.png').setColor(0xb99551)
          .setFooter({ text: 'TEST ADMIN • Sans gains • Expire dans 15 minutes • Configuration enregistrée' })],
        components: [new ActionRowBuilder().addComponents(new ButtonBuilder()
          .setCustomId(PREFIX + id).setLabel('Ouvrir la case du jour').setStyle(ButtonStyle.Success))],
        files: [new AttachmentBuilder(image, { name: 'calendrier-avent-test.png' })],
        allowedMentions: { parse: [] },
      });
    } catch (error) { sessions.delete(id); throw error; }
  }

  async function open(interaction) {
    prune();
    const session = sessions.get(interaction.customId.slice(PREFIX.length));
    if (!session) throw new Error('Ce test a expiré ou le bot a redémarré. Relance /avent-test.');
    if (session.owner !== interaction.user.id || session.guild !== interaction.guildId ||
        interaction.message?.author?.id !== interaction.client.user.id) {
      throw new Error('Ce test ne t’appartient pas ou son bouton est invalide. Lance ton propre /avent-test.');
    }
    const repeated = !!session.result;
    // No await between draw and assignment: concurrent clicks keep one result.
    if (!session.result) session.result = chooseReward(session.gift, rng);
    const reward = session.result;
    const credits = reward.credits.map(item => `${item.quantity} × ${item.itemTypeId}`).join('\n');
    const roles = reward.roles.map(id => `<@&${id}> — jusqu’à minuit Paris (simulation uniquement)`).join('\n');
    const raffle = reward.raffle ? `\n🎫 Ticket simulé pour le lot **${reward.raffle.label}**. Tirage prévu le lendemain à 9 h, heure de Paris. Aucun numéro réel attribué et aucune inscription à la tombola.` : '';
    const detail = `${repeated ? 'Tu as déjà testé' : 'Tu viens d’ouvrir'} la case ${session.day} !\n**${reward.label}**${raffle}\n${credits}\n${roles}`.trim();
    await interaction.editReply({
      content: '**SIMULATION — AUCUN GAIN DISTRIBUÉ**\n' + detail.slice(0, 1700) +
        '\n\nAucun objet ni rôle attribué. Ton ouverture réelle reste disponible.' +
        (repeated ? '\nMême tirage conservé. Relance /avent-test pour un nouveau test.' : ''),
      allowedMentions: { parse: [] },
    });
  }

  async function handle(interaction) {
    const command = interaction.isChatInputCommand?.() && interaction.commandName === 'avent-test';
    const button = interaction.isButton?.() && interaction.customId.startsWith(PREFIX);
    if (!command && !button) return false;
    // Acknowledge before any database read, render or member refresh.
    await interaction.deferReply({ ephemeral: true });
    try {
      await assertAdmin(interaction);
      if (command) await preview(interaction);
      else await open(interaction);
    } catch (error) {
      await interaction.editReply({ content: error.message, allowedMentions: { parse: [] } });
    }
    return true;
  }
  return { handle };
}

module.exports = { createAdventTestHandler };
