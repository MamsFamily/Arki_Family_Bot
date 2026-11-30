const { ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder, EmbedBuilder } = require('discord.js');
const { createHash } = require('node:crypto');
const { Repository } = require('./repository');
const { createAdventService } = require('./service');
const { createDiscordAdapter } = require('./discord');
const { renderCalendar, CALENDAR_STYLE } = require('./image');
const { parisDate } = require('./model');
const inventory = require('../inventoryManager');
const cron = require('node-cron');

const repository = new Repository();
const testHandler = require('./test-command').createAdventTestHandler({
  readConfig: async () => { await repository.init(); return repository.config(); },
});
let service;
let currentClient;
let timer;
let midnightTask;
let ticking = false;

function serviceFor(client) {
  if (!service || currentClient !== client) {
    currentClient = client;
    service = createAdventService({ repository, inventory, discord: createDiscordAdapter(client) });
  }
  return service;
}

async function updatePublicMessage(client) {
  try { await repository.withLock('publication', async repo => {
    const config = await repo.config();
    const pub = await repo.publication();
    if (!pub.messageId && pub.status !== 'queued') return;
    if (!pub.messageId && pub.status === 'sending') return;
    const today = parisDate();
    const signature = createHash('sha256').update(JSON.stringify({
      revision: config.revision, imageRevision: pub.imageRevision, date: today, style: CALENDAR_STYLE,
    })).digest('hex');
    if (pub.signature === signature && pub.status !== 'queued') return;
    if (!config.guildId || !config.channelId) throw new Error('Serveur et salon du calendrier manquants.');
    const channel = await client.channels.fetch(config.channelId);
    if (!channel || channel.guildId !== config.guildId || !channel.isSendable()) throw new Error('Salon Discord du calendrier inaccessible.');
    // Refuse to silently create a second calendar when its destination changed.
    if (pub.messageId && (pub.channelId !== config.channelId || pub.guildId !== config.guildId)) {
      throw new Error('Le message existant est dans un autre salon ou serveur. Conserve sa destination pour le mettre à jour.');
    }
    const active = config.enabled && today.year === config.year && today.month === 12 && today.day <= 24;
    const image = await renderCalendar(config);
    const embed = new EmbedBuilder().setTitle(config.title).setDescription(config.message || 'Ouvre la case du jour.')
      .setImage('attachment://calendrier-avent.png').setColor(0xb99551)
      .setFooter({ text: 'Une ouverture par joueur et par jour • Heure de Paris • Aucun rattrapage' });
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`advent:open:${config.year}`).setLabel('Ouvrir la case du jour')
        .setStyle(ButtonStyle.Success).setDisabled(!active),
    );
    const body = {
      embeds: [embed], components: [row], files: [new AttachmentBuilder(image, { name: 'calendrier-avent.png' })],
      allowedMentions: { parse: [] },
    };
    let message;
    if (pub.messageId) {
      message = await channel.messages.fetch(pub.messageId);
      await message.edit({ ...body, attachments: [] });
    } else {
      // A persisted sending state prevents blind duplicate sends after a crash.
      await repo.updatePublication({ status: 'sending', updatedAt: new Date().toISOString() });
      message = await channel.send(body);
    }
    await repo.updatePublication({
      messageId: message.id, channelId: config.channelId, guildId: config.guildId,
      signature, status: 'published', error: null, updatedAt: new Date().toISOString(),
    });
  }); } catch (error) {
    if (error.status !== 409) await repository.updatePublication({
      status: 'error', error: error.code ? `Discord : ${error.code}` : error.message,
      updatedAt: new Date().toISOString(),
    });
    throw error;
  }
}

async function tick(client) {
  if (ticking) return;
  ticking = true;
  try {
    await serviceFor(client).resume();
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
    const confirmation = `${alreadyClaimed ? 'Tu as déjà ouvert' : 'Tu viens d’ouvrir'} la case ${claim.day} !\n**${claim.reward.label}**\n${credits}\n${roles}`.trim();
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
