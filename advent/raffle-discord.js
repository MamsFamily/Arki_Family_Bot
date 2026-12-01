const { createHash } = require('node:crypto');
const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');

const marker = id => `Tombola Avent • ${id}`;

function createRaffleDiscord(client) {
  async function channelFor(raffle) {
    const channel = await client.channels.fetch(raffle.channel_id);
    if (!channel || channel.guildId !== raffle.guild_id || !channel.isSendable()) {
      throw new Error('Salon du résultat de tombola inaccessible.');
    }
    return channel;
  }
  return {
    async raffleWinnerName(guildId, userId) {
      const guild = await client.guilds.fetch(guildId);
      try {
        const member = await guild.members.fetch({ user: userId, force: true });
        return member.displayName || member.user.globalName || member.user.username;
      } catch (error) {
        if (Number(error.code) !== 10007) throw error;
        // Leaving the server after entering must not silently redraw a winner.
        const user = await client.users.fetch(userId, { force: true });
        return user.globalName || user.username;
      }
    },
    async announceRaffle(raffle) {
      const channel = await channelFor(raffle);
      const name = raffle.winner_name.replace(/([\\`*_~|<>])/g, '\\$1').slice(0, 200);
      const prize = raffle.prize.label.replace(/([\\`*_~|<>])/g, '\\$1');
      return channel.send({
        embeds: [new EmbedBuilder().setTitle('🎫 Résultat de la tombola de l’Avent')
          .setDescription(`Le **ticket n° ${raffle.winner_ticket}** de **${name}** (<@${raffle.winner_user_id}>) remporte le lot **${prize}** !\nLe lot a été ajouté à son inventaire.\nMerci à tous : chacun peut participer aux prochaines tombolas.`)
          .setColor(0xb99551).setFooter({ text: marker(raffle.id) })],
        allowedMentions: { parse: [] },
        nonce: createHash('sha256').update(`advent-raffle:${raffle.id}`).digest('hex').slice(0, 24),
        enforceNonce: true,
      });
    },
    async findRaffleAnnouncement(raffle) {
      const channel = await channelFor(raffle);
      if (!channel.permissionsFor(client.user)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory])) {
        throw new Error('Lecture de l’historique impossible : annonce de tombola à vérifier, sans nouvel envoi.');
      }
      const since = new Date(raffle.announcement_started_at).getTime();
      if (!Number.isFinite(since)) throw new Error('Date de l’annonce de tombola inconnue. Vérification manuelle nécessaire.');
      let before;
      for (let page = 0; page < 10; page++) {
        const messages = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
        for (const message of messages.values()) {
          if (message.author.id === client.user.id && message.embeds.some(embed => embed.footer?.text === marker(raffle.id))) {
            return message;
          }
        }
        const oldest = messages.last();
        if (!oldest || messages.size < 100 || oldest.createdTimestamp < since - 1000) return null;
        before = oldest.id;
      }
      throw new Error('Historique trop volumineux pour confirmer l’annonce de tombola. Aucun second envoi effectué.');
    },
  };
}

module.exports = { createRaffleDiscord };
