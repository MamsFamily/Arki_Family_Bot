const { assertSafeRole } = require('../roleButtonCommand');
const { getSettings } = require('../settingsManager');

function createDiscordAdapter(client) {
  const guild = id => client.guilds.fetch(id);
  const member = async (guildId, userId) => (await guild(guildId)).members.fetch({ user: userId, force: true });
  return {
    async validateRole(guildId, roleId) {
      const g = await guild(guildId);
      const role = await g.roles.fetch(roleId, { force: true });
      const bot = await g.members.fetchMe({ force: true });
      assertSafeRole(role, g, bot, getSettings());
    },
    async hasRole(guildId, userId, roleId) {
      return (await member(guildId, userId)).roles.cache.has(roleId);
    },
    async addRole(guildId, userId, roleId) {
      await (await member(guildId, userId)).roles.add(roleId, 'Cadeau du calendrier de l’Avent jusqu’à minuit Paris');
    },
    async removeRole(guildId, userId, roleId) {
      try {
        const g = await guild(guildId);
        if (!await g.roles.fetch(roleId, { force: true })) return;
        const m = await member(guildId, userId);
        if (m.roles.cache.has(roleId)) await m.roles.remove(roleId, 'Fin du rôle temporaire du calendrier de l’Avent');
      } catch (error) {
        if ([10007, 10011, 10013].includes(error.code)) return; // Left member or deleted role.
        throw error;
      }
    },
  };
}

module.exports = { createDiscordAdapter };
