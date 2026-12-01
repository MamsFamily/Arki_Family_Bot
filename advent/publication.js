const { createHash } = require('node:crypto');
const { PermissionFlagsBits } = require('discord.js');
const { parisDate } = require('./model');

const UNCONFIRMED = 'Envoi engagé sans confirmation. Vérifie le salon et les journaux du bot avant toute nouvelle publication pour éviter un doublon.';

function canReadHistory(channel, client) {
  return channel.permissionsFor(client.user)?.has([
    PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory,
  ]);
}

async function queueCalendarPublication(repository) {
  // Serialize Dashboard requests with the bot's sender, not just other requests.
  return repository.withLock('publication', async repo => {
    const config = await repo.config();
    if (!config.guildId || !config.channelId) throw new Error('Sauvegarde le serveur et le salon avant de publier.');
    const pub = await repo.publication();
    if (pub.status === 'sending' && !pub.messageId) throw new Error(UNCONFIRMED);
    await repo.updatePublication({ status: 'queued', error: null, requestedAt: new Date().toISOString() });
  });
}

function createCalendarPublisher({ repository, createBody, styleVersion, now = () => new Date() }) {
  return async function updatePublicMessage(client) {
    return repository.withLock('publication', async repo => {
      let sending = false;
      try {
        const config = await repo.config();
        const pub = await repo.publication();
        if (!pub.messageId && pub.status !== 'queued') return;
        const instant = now(), today = parisDate(instant);
        const signature = createHash('sha256').update(JSON.stringify({
          revision: config.revision, imageRevision: pub.imageRevision, date: today, style: styleVersion,
        })).digest('hex');
        if (pub.signature === signature && pub.status !== 'queued') return;
        if (!config.guildId || !config.channelId) throw new Error('Serveur et salon du calendrier manquants.');
        const channel = await client.channels.fetch(config.channelId);
        if (!channel || channel.guildId !== config.guildId || !channel.isSendable()) {
          throw new Error('Salon Discord du calendrier inaccessible.');
        }
        if (pub.messageId && pub.guildId !== config.guildId) {
          throw new Error('Le message existant est dans un autre serveur. Aucun calendrier déplacé ou créé.');
        }
        const moving = !!pub.messageId && pub.channelId !== config.channelId;
        if (moving) {
          if (pub.status !== 'queued') {
            throw new Error('Le salon a changé. Après suppression de l’ancien message, clique sur « Publier / mettre à jour » pour autoriser la publication dans le nouveau salon.');
          }
          if (!pub.channelId) throw new Error('Ancien salon du calendrier inconnu. Vérifie la publication précédente avant de republier.');
          // Never look up the old ID in the NEW channel: a 10008 there says
          // nothing about whether the original message still exists.
          const previous = await client.channels.fetch(pub.channelId);
          if (!previous || previous.guildId !== config.guildId || !previous.messages ||
              !canReadHistory(previous, client)) {
            throw new Error('Ancien salon inaccessible : vérifie les permissions Voir le salon et Voir les anciens messages du bot. Aucun nouveau message créé.');
          }
          let missing = false;
          try { await previous.messages.fetch({ message: pub.messageId, force: true }); }
          catch (error) {
            if (Number(error.code) !== 10008) throw error;
            missing = true;
          }
          if (!missing) {
            throw new Error('L’ancien message du calendrier existe encore dans l’ancien salon. Supprime-le avant de demander une publication dans le nouveau salon.');
          }
        }
        const body = await createBody(config, today, instant);
        async function sendNew() {
          // Drop the deleted ID BEFORE sending. An uncertain send must never
          // return to that deleted ID and trigger another automatic creation.
          await repo.updatePublication({
            status: 'sending', messageId: null, signature: null, error: null,
            previousMessageId: pub.messageId || pub.previousMessageId || null,
            previousChannelId: pub.messageId ? pub.channelId : pub.previousChannelId || null,
            channelId: config.channelId, guildId: config.guildId,
            updatedAt: now().toISOString(),
          });
          sending = true;
          return channel.send(body);
        }
        let message;
        if (moving) {
          message = await sendNew();
        } else if (pub.messageId) {
          try {
            message = await channel.messages.fetch({ message: pub.messageId, force: true });
            await message.edit({ ...body, attachments: [] });
          } catch (error) {
            if (Number(error.code) !== 10008) throw error;
            // Discord can hide messages when history access is missing.
            // A 10008 alone is therefore insufficient proof of deletion.
            if (!canReadHistory(channel, client)) {
              throw new Error('Message introuvable : vérifie les permissions Voir le salon et Voir les anciens messages du bot. Aucun nouveau message créé.');
            }
            if (pub.status !== 'queued') {
              throw new Error('Le message du calendrier est introuvable. Clique sur « Publier / mettre à jour » pour autoriser sa recréation dans ce salon.');
            }
            message = await sendNew();
          }
        } else {
          message = await sendNew();
        }
        await repo.updatePublication({
          messageId: message.id, channelId: config.channelId, guildId: config.guildId,
          signature, status: 'published', error: null, updatedAt: now().toISOString(),
        });
      } catch (error) {
        // Keep the uncertainty barrier even after a send timeout or a failed
        // post-send checkpoint. Neither polling nor another click may resend.
        await repo.updatePublication({
          status: sending ? 'sending' : 'error',
          error: sending ? UNCONFIRMED : error.code ? `Discord : ${error.code}` : error.message,
          updatedAt: now().toISOString(),
        });
        throw error;
      }
    });
  };
}

module.exports = { createCalendarPublisher, queueCalendarPublication };
