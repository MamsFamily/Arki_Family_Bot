const { ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder, EmbedBuilder } = require('discord.js');
const { Repository } = require('./repository');
const { createAdventService } = require('./service');
const { createDiscordAdapter } = require('./discord');
const { renderCalendar, CALENDAR_STYLE } = require('./image');
const { createCalendarPublisher } = require('./publication');
const { createRaffleService } = require('./raffle-service');
const { createRaffleDiscord } = require('./raffle-discord');
const inventory = require('../inventoryManager');
const cron = require('node-cron');

const repository = new Repository();
const testHandler = require('./test-command').createAdventTestHandler({
  readConfig: async () => { await repository.init(); return repository.config(); },
});
let service;
let raffleService;
let currentClient;
let timer;
let midnightTask;
let morningTask;
let ticking = false;

function serviceFor(client) {
  if (!service || currentClient !== client) {
    currentClient = client;
    service = createAdventService({ repository, inventory, discord: createDiscordAdapter(client) });
    raffleService = createRaffleService({ repository, inventory, discord: createRaffleDiscord(client) });
  }
  return service;
}

const updatePublicMessage = createCalendarPublisher({
  repository, styleVersion: CALENDAR_STYLE,
  async createBody(config, today, instant) {
    const active = config.enabled && today.year === config.year && today.month === 12 && today.day <= 24;
    const image = await renderCalendar(config, instant);
    const embed = new EmbedBuilder().setTitle(config.title).setDescription(config.message || 'Ouvre la case du jour.')
      .setImage('attachment://calendrier-avent.png').setColor(0xb99551)
      .setFooter({ text: 'Une ouverture par joueur et par jour • Heure de Paris • Aucun rattrapage' });
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`advent:open:${config.year}`).setLabel('Ouvrir la case du jour')
        .setStyle(ButtonStyle.Success).setDisabled(!active),
    );
    return {
      embeds: [embed], components: [row], files: [new AttachmentBuilder(image, { name: 'calendrier-avent.png' })],
      allowedMentions: { parse: [] },
    };
  },
});

async function tick(client) {
  if (ticking) return;
  ticking = true;
  try {
    await serviceFor(client).resume();
    await raffleService.resume();
    await updatePublicMessage(client);
  } catch (error) {
    // Don't conflate failed role deliveries with message publication failure.
    console.error('[Avent] Synchronisation interrompue :', error.code || error.message);
  } finally { ticking = false; }
}

async function initRuntime(client) {
  await repository.init();
  if (timer) clearInterval(timer);
  await tick(client);
  timer = setInterval(() => tick(client), 30 * 1000);
  timer.unref?.();
  midnightTask?.stop();
  midnightTask = cron.schedule('0 0 * * *', () => tick(client), { timezone: 'Europe/Paris' });
  morningTask?.stop();
  morningTask = cron.schedule('0 9 * * *', () => tick(client), { timezone: 'Europe/Paris' });
}

async function handleInteraction(interaction) {
  if (await testHandler.handle(interaction)) return true;
  if (!interaction.isButton() || !interaction.customId.startsWith('advent:open:')) return false;
  await interaction.deferReply({ ephemeral: true });
  try {
    const match = interaction.customId.match(/^advent:open:(\d{4})$/);
    if (!match || !interaction.guildId || interaction.message?.author?.id !== interaction.client.user.id) {
      throw new Error('Ce bouton ne correspond pas à un calendrier valide du serveur.');
    }
    const { claim, alreadyClaimed } = await serviceFor(interaction.client).open({
      year: Number(match[1]), guildId: interaction.guildId, userId: interaction.user.id,
    });
    const credits = claim.reward.credits.map(item => `${item.quantity} × ${item.itemTypeId}`).join('\n');
    const roles = claim.reward.roles.map(id => `<@&${id}> — jusqu’à minuit Paris (sans retirer un rôle déjà possédé)`).join('\n');
    const ticket = claim.reward.ticket;
    const raffle = ticket ? `\n🎫 Tu as gagné le ticket de tombola **n° ${ticket.number}** pour le lot **${ticket.prizeLabel}** ! Tirage le ${new Date(ticket.drawAt).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })} à **9 h, heure de Paris** (le lendemain matin de l’ouverture).` : '';
    const confirmation = `${alreadyClaimed ? 'Tu as déjà ouvert' : 'Tu viens d’ouvrir'} la case ${claim.day} !\n**${claim.reward.label}**${raffle}\n${credits}\n${roles}`.trim();
    await interaction.editReply({
      content: confirmation.length > 1950 ? confirmation.slice(0, 1850) + '\n… Retrouve les objets dans ton inventaire.' : confirmation,
      allowedMentions: { parse: [] },
    });
  } catch (error) {
    await interaction.editReply({ content: error.message, allowedMentions: { parse: [] } });
  }
  return true;
}

module.exports = { repository, serviceFor, initRuntime, handleInteraction, updatePublicMessage };
