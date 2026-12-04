const { randomInt } = require('node:crypto');
const { RaffleRepository } = require('./raffle-repository');

function createRaffleService({ repository, inventory, discord, now = () => new Date(), rng = randomInt,
  storeFor = repo => new RaffleRepository(repo.db()) }) {
  async function process(store, initial, config) {
    let raffle = initial;
    if (raffle.status === 'open') {
      raffle = await store.chooseWinner(raffle, rng);
      if (raffle.status === 'empty') return;
    }
    if (!raffle.winner_user_id || !Number.isSafeInteger(raffle.winner_ticket)) {
      throw new Error('Gagnant de tombola incomplet. Aucun nouveau tirage effectué.');
    }
    if (raffle.status !== 'delivered') {
      await inventory.applyInventoryCredits(
        raffle.winner_user_id, [{ itemTypeId: `[libre] ${raffle.prize.label}`, quantity: 1 }], 'advent-raffle',
        `Tombola du calendrier ${raffle.year} — ${raffle.day} décembre — ticket n° ${raffle.winner_ticket} — ${raffle.prize.label}`,
        { idempotencyKey: `advent-raffle:${raffle.id}` },
      );
    }
    if (!raffle.inventory_cleaned_at) {
      const ticketIds = await store.ticketInventoryIds(raffle.id);
      if (ticketIds.length !== Number(raffle.ticket_count) || ticketIds.some(id => typeof id !== 'string' || !id)) {
        throw new Error('La liste des tickets ne correspond pas à cette tombola. Nettoyage interrompu.');
      }
      await inventory.removeInventoryItems(ticketIds);
    }
    raffle = await store.update(raffle.id, {
      status: 'delivered', inventory_cleaned_at: raffle.inventory_cleaned_at || now().toISOString(), error: null,
    });
    if (!raffle.winner_name) {
      const name = await discord.raffleWinnerName(raffle.guild_id, raffle.winner_user_id);
      raffle = await store.update(raffle.id, { winner_name: name });
    }
    if (raffle.announcement_status === 'published') return;
    if (raffle.announcement_status === 'sending') {
      // A timeout or a crash after Discord accepted an announcement must not
      // create another one. Recover only a positively identified message.
      const found = await discord.findRaffleAnnouncement(raffle);
      if (!found) throw new Error('Annonce de tombola engagée sans confirmation. Vérifie le salon ; aucun second message envoyé.');
      await store.update(raffle.id, { announcement_status: 'published', announcement_id: found.id, error: null });
      return;
    }
    const channel = config.guildId === raffle.guild_id && config.year === raffle.year && config.channelId
      ? config.channelId : raffle.channel_id;
    raffle = await store.update(raffle.id, {
      channel_id: channel, announcement_status: 'sending', announcement_started_at: now().toISOString(), error: null,
    });
    let message;
    try { message = await discord.announceRaffle(raffle); }
    catch (error) {
      // These are definitive Discord rejections, not an uncertain network send.
      // Retry after permissions/channel issues are fixed, keeping the same winner.
      if ([10003, 50001, 50013, 50035].includes(Number(error.code))) {
        await store.update(raffle.id, { announcement_status: 'pending' });
      }
      throw error;
    }
    await store.update(raffle.id, { announcement_status: 'published', announcement_id: message.id, error: null });
  }

  async function resume() {
    return repository.withLock('config', async repo => {
      const store = storeFor(repo), config = await repo.config();
      const results = [];
      for (const raffle of await store.due(now())) {
        try {
          await process(store, raffle, config);
          results.push({ id: raffle.id, ok: true });
        } catch (error) {
          await store.update(raffle.id, { error: error.code ? `Discord : ${error.code}` : error.message });
          results.push({ id: raffle.id, ok: false });
        }
      }
      return results;
    });
  }
  return { resume };
}

module.exports = { createRaffleService };
