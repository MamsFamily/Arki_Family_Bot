const pgStore = require('../pgStore');
const { defaultConfig } = require('./model');
const { isDeepStrictEqual } = require('node:util');
const { RaffleRepository, RAFFLE_SCHEMA } = require('./raffle-repository');

class Repository {
  constructor(queryable = null) { this.queryable = queryable; this.initializing = null; }
  db() {
    if (this.queryable) return this.queryable;
    if (!pgStore.isPostgres() || !pgStore.getPool()) throw new Error('Le calendrier nécessite PostgreSQL, sans stockage local de secours.');
    return pgStore.getPool();
  }
  async init() {
    if (!this.initializing) this.initializing = this.db().query(`
      CREATE TABLE IF NOT EXISTS arki_advent_config (id INTEGER PRIMARY KEY CHECK(id=1), value JSONB NOT NULL);
      CREATE TABLE IF NOT EXISTS arki_advent_claims (
        id UUID PRIMARY KEY, year INTEGER NOT NULL, day INTEGER NOT NULL CHECK(day BETWEEN 1 AND 24),
        guild_id TEXT NOT NULL, user_id TEXT NOT NULL, reward JSONB NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending', error TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(year, day, guild_id, user_id)
      );
      CREATE TABLE IF NOT EXISTS arki_advent_roles (
        claim_id UUID NOT NULL REFERENCES arki_advent_claims(id), role_id TEXT NOT NULL,
        guild_id TEXT NOT NULL, user_id TEXT NOT NULL, owned_before BOOLEAN NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending', expires_at TIMESTAMPTZ NOT NULL,
        error TEXT, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY(claim_id,role_id)
      );
      CREATE TABLE IF NOT EXISTS arki_advent_publication (id INTEGER PRIMARY KEY CHECK(id=1), value JSONB NOT NULL);
      ${RAFFLE_SCHEMA}
    `).catch(error => { this.initializing = null; throw error; });
    await this.initializing;
  }
  async withLock(key, callback) {
    await this.init();
    const client = await this.db().connect();
    try {
      const lock = await client.query('SELECT pg_try_advisory_lock(hashtext($1)) AS locked', [`arki-advent:${key}`]);
      if (!lock.rows[0]?.locked) throw Object.assign(new Error('Une opération du calendrier est en cours. Réessaie dans un instant.'), { status: 409 });
      return await callback(new Repository(client));
    } finally {
      try { await client.query('SELECT pg_advisory_unlock(hashtext($1))', [`arki-advent:${key}`]); }
      finally { client.release(); }
    }
  }
  async config() {
    const result = await this.db().query('SELECT value FROM arki_advent_config WHERE id=1');
    return result.rows[0]?.value || defaultConfig();
  }
  async saveConfig(config) {
    return this.withLock('config', async repo => {
      const existing = await repo.config();
      if (existing.revision !== config.revision) throw Object.assign(new Error('La configuration a changé. Recharge la page avant de réessayer.'), { status: 409 });
      const used = await repo.db().query('SELECT DISTINCT day FROM arki_advent_claims WHERE year=$1 AND guild_id=$2', [existing.year, existing.guildId]);
      if (used.rows.length && (config.year !== existing.year || config.guildId !== existing.guildId)) {
        // A new annual edition is allowed; switching guilds mid-edition is not.
        if (config.year === existing.year) throw new Error('Impossible de changer de serveur pendant une édition déjà ouverte.');
      }
      if (config.year === existing.year) {
        for (const { day } of used.rows) {
          if (!isDeepStrictEqual(config.days[day - 1], existing.days[day - 1])) {
            throw new Error(`Le jour ${day} a déjà été ouvert : ses cadeaux ne peuvent plus être modifiés.`);
          }
        }
      }
      const saved = { ...config, revision: config.revision + 1 };
      await repo.db().query('INSERT INTO arki_advent_config(id,value) VALUES(1,$1::jsonb) ON CONFLICT(id) DO UPDATE SET value=EXCLUDED.value', [JSON.stringify(saved)]);
      return saved;
    });
  }
  async findClaim(year, day, guild, user) {
    return (await this.db().query('SELECT * FROM arki_advent_claims WHERE year=$1 AND day=$2 AND guild_id=$3 AND user_id=$4', [year, day, guild, user])).rows[0];
  }
  async playerClaims(year, guild, user) {
    return (await this.db().query(
      `SELECT c.day,c.status,c.reward,
       CASE WHEN r.winner_ticket IS NOT NULL THEN jsonb_build_object(
         'winnerTicket',r.winner_ticket,'winnerName',r.winner_name,
         'isWinner',r.winner_user_id=c.user_id,'delivered',r.status='delivered') ELSE NULL END AS raffle_result
       FROM arki_advent_claims c LEFT JOIN arki_advent_raffle_tickets t ON t.claim_id=c.id
       LEFT JOIN arki_advent_raffles r ON r.id=t.raffle_id
       WHERE c.year=$1 AND c.guild_id=$2 AND c.user_id=$3 ORDER BY c.day`,
      [year, guild, user]
    )).rows;
  }
  async insertClaim(claim) {
    const insert = async () => (await this.db().query(
      'INSERT INTO arki_advent_claims(id,year,day,guild_id,user_id,reward) VALUES($1,$2,$3,$4,$5,$6::jsonb) RETURNING *',
      [claim.id, claim.year, claim.day, claim.guild_id, claim.user_id, JSON.stringify(claim.reward)]
    )).rows[0];
    if (!claim.reward.raffle) return insert();
    await this.db().query('BEGIN');
    try {
      const config = await this.config();
      const saved = await new RaffleRepository(this.db()).issueTicket(await insert(), config.channelId);
      await this.db().query('COMMIT');
      return saved;
    } catch (error) {
      await this.db().query('ROLLBACK');
      throw error;
    }
  }
  async claimStatus(id, status, error = null) {
    await this.db().query('UPDATE arki_advent_claims SET status=$2,error=$3,updated_at=NOW() WHERE id=$1', [id, status, error]);
  }
  async history(year, guild) {
    return (await this.db().query(
      `SELECT c.*,
       (SELECT string_agg(COALESCE(r.error,'Retrait du rôle en attente'), '; ')
        FROM arki_advent_roles r WHERE r.claim_id=c.id
        AND r.status IN ('pending','active') AND r.expires_at <= NOW()) AS role_error
       FROM arki_advent_claims c WHERE c.year=$1 AND c.guild_id=$2 ORDER BY c.created_at DESC LIMIT 100`,
      [year, guild]
    )).rows;
  }
  async pending() {
    return (await this.db().query("SELECT * FROM arki_advent_claims WHERE status='pending' ORDER BY updated_at LIMIT 30")).rows;
  }
  async role(claimId, roleId) {
    return (await this.db().query('SELECT * FROM arki_advent_roles WHERE claim_id=$1 AND role_id=$2', [claimId, roleId])).rows[0];
  }
  async insertRole(claim, roleId, owned, expiresAt) {
    return (await this.db().query(
      `INSERT INTO arki_advent_roles(claim_id,role_id,guild_id,user_id,owned_before,expires_at)
       VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING *`,
      [claim.id, roleId, claim.guild_id, claim.user_id, owned, expiresAt]
    )).rows[0] || this.role(claim.id, roleId);
  }
  async roleStatus(claimId, roleId, status, error = null) {
    await this.db().query('UPDATE arki_advent_roles SET status=$3,error=$4,updated_at=NOW() WHERE claim_id=$1 AND role_id=$2', [claimId, roleId, status, error]);
  }
  async expiring(date) {
    return (await this.db().query("SELECT * FROM arki_advent_roles WHERE status IN ('pending','active') AND expires_at <= $1 ORDER BY updated_at LIMIT 100", [date])).rows;
  }
  async activeRole(guild, user, role, date) {
    return (await this.db().query(
      "SELECT * FROM arki_advent_roles WHERE guild_id=$1 AND user_id=$2 AND role_id=$3 AND status IN ('pending','active') AND expires_at > $4 LIMIT 1",
      [guild, user, role, date]
    )).rows[0];
  }
  async expiredRole(guild, user, role, date) {
    return (await this.db().query(
      "SELECT * FROM arki_advent_roles WHERE guild_id=$1 AND user_id=$2 AND role_id=$3 AND status IN ('pending','active') AND expires_at <= $4",
      [guild, user, role, date]
    )).rows;
  }
  async publication() {
    return (await this.db().query('SELECT value FROM arki_advent_publication WHERE id=1')).rows[0]?.value || {};
  }
  async updatePublication(patch) {
    await this.db().query(
      `INSERT INTO arki_advent_publication(id,value) VALUES(1,$1::jsonb)
       ON CONFLICT(id) DO UPDATE SET value=arki_advent_publication.value || EXCLUDED.value`,
      [JSON.stringify(patch)]
    );
  }
}

module.exports = { Repository };
