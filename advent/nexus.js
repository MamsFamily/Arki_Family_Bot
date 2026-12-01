const { createAdventService } = require('./service');
const { parisDate, assertToday } = require('./model');
const { renderCalendar, CALENDAR_STYLE } = require('./image');

class CalendarError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function playerClaim(claim) {
  return {
    day: claim.day, status: claim.status,
    reward: {
      label: claim.reward.label,
      credits: claim.reward.credits.map(({ itemTypeId, quantity }) => ({ itemTypeId, quantity })),
      roles: [...claim.reward.roles],
      ...(claim.reward.ticket ? { ticket: {
        ...claim.reward.ticket,
        ...(claim.raffle_result ? { result: claim.raffle_result } : {}),
      } } : {}),
    },
  };
}

function createNexusCalendar({ repository, now = () => new Date(), render = renderCalendar, rng }) {
  // No inventory/Discord adapter here: the website can reserve, never deliver.
  const service = createAdventService({ repository, now, rng });
  async function configFor(guild) {
    await repository.init();
    const config = await repository.config();
    if (!guild || config.guildId !== guild) throw new CalendarError(503, 'Le calendrier de ce serveur n’est pas configuré.');
    return config;
  }
  function metadata(guild) {
    return { schemaVersion: 1, guildId: guild, fetchedAt: now().toISOString() };
  }
  function state(config, guild) {
    const today = parisDate(now());
    const day = today.year > config.year ? 25 : today.year === config.year && today.month === 12 ? today.day : 0;
    return {
      ...metadata(guild), title: config.title, year: config.year, enabled: config.enabled, today,
      canOpenToday: config.enabled && day >= 1 && day <= 24 && !!config.days[day - 1]?.rewards.length,
      imageVersion: `${CALENDAR_STYLE}:${config.year}:${config.revision}:${today.year}-${today.month}-${today.day}`,
      days: config.days.map(entry => ({ day: entry.day, state: entry.day < day ? 'past' : entry.day === day ? 'today' : 'future' })),
    };
  }
  return {
    async publicState(guild) { return state(await configFor(guild), guild); },
    async image(guild) { return render(await configFor(guild), now()); },
    async personalState(guild, actor) {
      const config = await configFor(guild);
      const claims = await repository.playerClaims(config.year, guild, actor);
      return { ...state(config, guild), discordUserId: actor, claims: claims.map(playerClaim) };
    },
    async open(guild, actor, input) {
      if (!input || !Number.isInteger(input.year) || !Number.isInteger(input.day) || input.day < 1 || input.day > 24) {
        throw new CalendarError(400, 'Année ou journée du calendrier invalide.');
      }
      const config = await configFor(guild);
      let today;
      try { today = assertToday(config, input.year, now()); }
      catch (error) { throw new CalendarError(400, error.message); }
      if (input.day !== today.day) throw new CalendarError(409, 'La journée a changé. Recharge le calendrier.');
      if (!config.days[today.day - 1]?.rewards.length) throw new CalendarError(409, 'Le cadeau du jour est encore en préparation.');
      const { claim, alreadyClaimed } = await service.reserve({
        year: input.year, expectedDay: input.day, guildId: guild, userId: actor,
      });
      return { ...metadata(guild), discordUserId: actor, claim: playerClaim(claim), alreadyClaimed };
    },
  };
}

module.exports = { createNexusCalendar, CalendarError };
