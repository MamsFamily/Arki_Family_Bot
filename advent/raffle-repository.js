const { randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { raffleDrawAt } = require('./model');

const RAFFLE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS arki_advent_raffles (
    id UUID PRIMARY KEY, year INTEGER NOT NULL, day INTEGER NOT NULL CHECK(day BETWEEN 1 AND 24),
    guild_id TEXT NOT NULL, reward_id TEXT NOT NULL, channel_id TEXT NOT NULL,
    prize JSONB NOT NULL, draw_at TIMESTAMPTZ NOT NULL, ticket_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'open', winner_ticket INTEGER, winner_user_id TEXT, winner_name TEXT,
    announcement_status TEXT NOT NULL DEFAULT 'pending', announcement_id TEXT,
    announcement_started_at TIMESTAMPTZ, inventory_cleaned_at TIMESTAMPTZ, error TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(year,day,guild_id,reward_id)
  );
  ALTER TABLE arki_advent_raffles ADD COLUMN IF NOT EXISTS inventory_cleaned_at TIMESTAMPTZ;
  CREATE TABLE IF NOT EXISTS arki_advent_raffle_tickets (
    raffle_id UUID NOT NULL REFERENCES arki_advent_raffles(id),
    claim_id UUID NOT NULL UNIQUE REFERENCES arki_advent_claims(id),
    number INTEGER NOT NULL CHECK(number>0), user_id TEXT NOT NULL,
    PRIMARY KEY(raffle_id,number), UNIQUE(raffle_id,user_id)
  );
  CREATE INDEX IF NOT EXISTS arki_advent_raffles_due ON arki_advent_raffles(draw_at);
`;

class RaffleRepository {
  constructor(db) { this.db = db; }

  // Called in the SAME transaction as the claim, under the shared config lock.
  async issueTicket(claim, channelId) {
    const { year, day, guild_id: guild, reward } = claim;
    await this.db.query(
      `INSERT INTO arki_advent_raffles(id,year,day,guild_id,reward_id,channel_id,prize,draw_at)
       VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8)
       ON CONFLICT(year,day,guild_id,reward_id) DO NOTHING`,
      [randomUUID(), year, day, guild, reward.id, channelId, JSON.stringify(reward.raffle), raffleDrawAt(year, day)],
    );
    const raffle = (await this.db.query(
      'SELECT * FROM arki_advent_raffles WHERE year=$1 AND day=$2 AND guild_id=$3 AND reward_id=$4 FOR UPDATE',
      [year, day, guild, reward.id],
    )).rows[0];
    if (!raffle || raffle.status !== 'open' || !isDeepStrictEqual(raffle.prize, reward.raffle)) {
      throw new Error('Cette tombola est déjà close ou son lot a changé. Aucun nouveau ticket attribué.');
    }
    const number = raffle.ticket_count + 1;
    await this.db.query(
      'INSERT INTO arki_advent_raffle_tickets(raffle_id,claim_id,number,user_id) VALUES($1,$2,$3,$4)',
      [raffle.id, claim.id, number, claim.user_id],
    );
    await this.db.query('UPDATE arki_advent_raffles SET ticket_count=$2,updated_at=NOW() WHERE id=$1', [raffle.id, number]);
    const inventoryId = `[libre] 🎫 Ticket tombola n° ${number} — ${reward.raffle.label} (${day}/12/${year})`;
    const ticket = { raffleId: raffle.id, number, prizeLabel: reward.raffle.label, drawAt: raffleDrawAt(year, day), inventoryId };
    const saved = { ...reward, ticket, credits: [...reward.credits, { itemTypeId: inventoryId, quantity: 1 }] };
    await this.db.query('UPDATE arki_advent_claims SET reward=$2::jsonb WHERE id=$1', [claim.id, JSON.stringify(saved)]);
    return { ...claim, reward: saved };
  }

  async due(date) {
    return (await this.db.query(
      `SELECT * FROM arki_advent_raffles WHERE draw_at <= $1 AND status <> 'empty'
       AND (status <> 'delivered' OR announcement_status <> 'published' OR inventory_cleaned_at IS NULL)
       ORDER BY draw_at,id LIMIT 30`, [date],
    )).rows;
  }
  async ticketInventoryIds(raffleId) {
    return (await this.db.query(
      `SELECT c.reward->'ticket'->>'inventoryId' AS inventory_id
       FROM arki_advent_raffle_tickets t
       JOIN arki_advent_claims c ON c.id=t.claim_id
       WHERE t.raffle_id=$1 ORDER BY t.number`,
      [raffleId],
    )).rows.map(row => row.inventory_id);
  }
  async summary(year, guild) {
    return (await this.db.query(
      'SELECT * FROM arki_advent_raffles WHERE year=$1 AND guild_id=$2 ORDER BY day DESC,id LIMIT 100', [year, guild],
    )).rows;
  }
  async chooseWinner(raffle, rng) {
    const count = Number((await this.db.query(
      'SELECT COUNT(*)::int AS count FROM arki_advent_raffle_tickets WHERE raffle_id=$1', [raffle.id],
    )).rows[0].count);
    if (!count) return this.update(raffle.id, { status: 'empty', error: null });
    const offset = rng(count);
    if (!Number.isInteger(offset) || offset < 0 || offset >= count) throw new Error('Tirage de tombola invalide.');
    const ticket = (await this.db.query(
      'SELECT * FROM arki_advent_raffle_tickets WHERE raffle_id=$1 ORDER BY number LIMIT 1 OFFSET $2', [raffle.id, offset],
    )).rows[0];
    if (!ticket) throw new Error('Ticket de tombola introuvable. Tirage interrompu.');
    return this.update(raffle.id, { status: 'drawn', winner_ticket: ticket.number, winner_user_id: ticket.user_id, error: null });
  }
  async update(id, patch) {
    const allowed = new Set(['status', 'winner_ticket', 'winner_user_id', 'winner_name', 'channel_id', 'inventory_cleaned_at',
      'announcement_status', 'announcement_id', 'announcement_started_at', 'error']);
    const entries = Object.entries(patch);
    if (!entries.length || entries.some(([key]) => !allowed.has(key))) throw new Error('Mise à jour de tombola invalide.');
    return (await this.db.query(
      `UPDATE arki_advent_raffles SET ${entries.map(([key], i) => `${key}=$${i + 2}`).join(',')},updated_at=NOW() WHERE id=$1 RETURNING *`,
      [id, ...entries.map(([, value]) => value)],
    )).rows[0];
  }
}

module.exports = { RaffleRepository, RAFFLE_SCHEMA };
