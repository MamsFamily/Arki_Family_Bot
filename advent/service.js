const { randomUUID } = require('node:crypto');
const { assertToday, chooseReward, midnightAfter, DISCORD_ID } = require('./model');

function createAdventService({ repository, inventory, discord, now = () => new Date(), rng }) {
  const rewardKey = claim => `advent:${claim.year}:${claim.guild_id}:${claim.day}:${claim.user_id}`;

  async function expireRole(repo, grant) {
    if (!grant.owned_before) {
      const other = await repo.activeRole(grant.guild_id, grant.user_id, grant.role_id, now());
      if (!other) {
        // Missing member/role is handled as already removed by the adapter.
        await discord.removeRole(grant.guild_id, grant.user_id, grant.role_id);
      }
    }
    await repo.roleStatus(grant.claim_id, grant.role_id, 'expired');
  }

  async function deliverRole(repo, claim, roleId) {
    const expires = midnightAfter(claim.year, claim.day);
    let grant = await repo.role(claim.id, roleId);
    if (grant?.status === 'expired') return;
    if (new Date(expires) <= now()) {
      if (grant) await expireRole(repo, grant);
      return; // Never grant yesterday's temporary role after a restart.
    }
    if (grant?.status === 'active') return;
    // Clean up the previous day before deciding whether the role was pre-owned.
    for (const old of await repo.expiredRole(claim.guild_id, claim.user_id, roleId, now())) {
      await expireRole(repo, old);
    }
    await discord.validateRole(claim.guild_id, roleId);
    if (!grant) {
      const owned = await discord.hasRole(claim.guild_id, claim.user_id, roleId);
      // Persist the baseline BEFORE the Discord request, so a retry after an
      // acknowledged-but-unrecorded role grant does not mistake it for pre-owned.
      grant = await repo.insertRole(claim, roleId, owned, expires);
    }
    if (!grant.owned_before) await discord.addRole(claim.guild_id, claim.user_id, roleId);
    await repo.roleStatus(claim.id, roleId, 'active');
  }

  async function deliver(repo, claim) {
    if (claim.status === 'delivered') return { claim, alreadyClaimed: true };
    try {
      if (claim.reward.credits.length) {
        await inventory.applyInventoryCredits(
          claim.user_id, claim.reward.credits, 'advent',
          `Calendrier de l’Avent ${claim.year} — jour ${claim.day} — ${claim.reward.label}`,
          { idempotencyKey: rewardKey(claim) },
        );
      }
      for (const role of claim.reward.roles) await deliverRole(repo, claim, role);
      await repo.claimStatus(claim.id, 'delivered');
      return { claim: { ...claim, status: 'delivered', error: null }, alreadyClaimed: false };
    } catch (error) {
      await repo.claimStatus(claim.id, 'pending', error.code ? `Discord : ${error.code}` : error.message);
      throw new Error('Ton ouverture est enregistrée, mais la livraison est incomplète. Aucun nouveau tirage ne sera effectué ; le bot réessaiera sans doubler les gains.');
    }
  }

  async function claimOpening({ year, guildId, userId, expectedDay }, reserveOnly) {
    if (!DISCORD_ID.test(guildId || '') || !DISCORD_ID.test(userId || '')) throw new Error('Compte ou serveur Discord invalide.');
    return repository.withLock('config', async repo => {
      const config = await repo.config();
      const today = assertToday(config, year, now());
      if (expectedDay !== undefined && expectedDay !== today.day) throw new Error('La journée a changé. Recharge le calendrier avant de l’ouvrir.');
      if (config.guildId !== guildId) throw new Error('Ce calendrier appartient à un autre serveur.');
      let claim = await repo.findClaim(year, today.day, guildId, userId);
      const existed = !!claim;
      if (!claim) {
        const reward = chooseReward(config.days[today.day - 1], rng);
        claim = await repo.insertClaim({
          id: randomUUID(), year, day: today.day, guild_id: guildId, user_id: userId, reward,
        });
      }
      // Website requests reserve the SAME claim as Discord. Only the bot's
      // delivery worker (or the real Discord button) performs delivery.
      if (reserveOnly) return { claim, alreadyClaimed: existed };
      const result = await deliver(repo, claim);
      return { ...result, alreadyClaimed: existed || result.alreadyClaimed };
    });
  }

  async function resume() {
    await repository.withLock('config', async repo => {
      // Finish only actual recorded openings, never create missed-day claims.
      for (const grant of await repo.expiring(now())) {
        try { await expireRole(repo, grant); }
        catch (error) {
          await repo.roleStatus(grant.claim_id, grant.role_id, grant.status, error.code ? `Discord : ${error.code}` : error.message);
        }
      }
      for (const claim of await repo.pending()) {
        try { await deliver(repo, claim); }
        catch { /* Remains pending with an explicit persisted error. */ }
      }
    });
  }
  return {
    open: args => claimOpening(args, false),
    reserve: args => claimOpening(args, true),
    resume,
  };
}

module.exports = { createAdventService };
