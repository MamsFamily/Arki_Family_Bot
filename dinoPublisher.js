// Synchronise la liste des prix dinos d'un salon Discord.
// Discord ne permet pas d'insérer un message entre deux autres : la liste est
// modifiée sur place si son ordre reste correct, sinon republiée en entier.

const FOOTER_PREFIX = "Arki' Family ─ Prix Dinos ─ ";
const UNKNOWN_MESSAGE = 10008;
const HISTORY_PAGES = 20;

let queue = Promise.resolve();

// Une seule publication à la fois (double clic, deux administrateurs).
function withPublishLock(task) {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
}

// Seul « message inconnu » signifie absent ; toute autre erreur interrompt la mise à jour.
async function fetchExisting(channel, id) {
  try {
    return await channel.messages.fetch(id);
  } catch (error) {
    if (error.code === UNKNOWN_MESSAGE) return null;
    throw error;
  }
}

async function deleteMessage(message) {
  try {
    await message.delete();
    return true;
  } catch (error) {
    if (error.code !== UNKNOWN_MESSAGE) console.error('[DinoShop] suppression impossible:', message.id, error.message);
    return false;
  }
}

// Messages de liste publiés par le bot, suivis ou oubliés. Le menu (composants)
// et les ventes flash (autre pied de page) ne sont jamais concernés.
async function findListMessages(channel, botId) {
  const found = [];
  let before;
  for (let page = 0; page < HISTORY_PAGES; page++) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before && { before }) });
    if (!batch.size) break;
    for (const message of batch.values()) {
      if (message.author?.id === botId && !message.components?.length &&
          message.embeds?.[0]?.footer?.text?.startsWith(FOOTER_PREFIX)) found.push(message);
      if (!before || BigInt(message.id) < BigInt(before)) before = message.id;
    }
    if (batch.size < 100) break;
  }
  return found;
}

/**
 * @param sections [{ key, embeds }] dans l'ordre d'affichage voulu
 * @param stored   letterMessages enregistrés
 * @param save     enregistre la nouvelle table des messages (remplace l'ancienne)
 */
async function syncDinoList({ channel, botId, sections, stored, save, pause = 400 }) {
  if (!sections.length) throw new Error('Aucun dino à publier');
  const wait = () => new Promise(resolve => setTimeout(resolve, pause));

  const slots = [];
  const tracked = [];
  for (const { key, embeds } of sections) {
    const entry = stored[key];
    const ids = entry?.messageIds || (entry?.messageId ? [entry.messageId] : []);
    for (let i = 0; i < embeds.length; i++) {
      slots.push({ key, embed: embeds[i], message: ids[i] ? await fetchExisting(channel, ids[i]) : null });
    }
  }
  // Anciens messages suivis : parties en trop et listes qui n'existent plus.
  for (const entry of Object.values(stored)) {
    for (const id of entry.messageIds || (entry.messageId ? [entry.messageId] : [])) {
      const message = await fetchExisting(channel, id);
      if (message) tracked.push(message);
    }
  }
  // Lu avant toute modification : un échec ici ne change rien dans le salon.
  const listed = await findListMessages(channel, botId);

  let missingSeen = false;
  let previous = 0n;
  const inPlace = slots.every(({ message }) => {
    if (!message) { missingSeen = true; return true; }
    const id = BigInt(message.id);
    const ordered = !missingSeen && id > previous;
    previous = id;
    return ordered;
  });

  const sent = [];
  const ids = [];
  try {
    for (const slot of slots) {
      if (inPlace && slot.message) {
        await slot.message.edit({ embeds: [slot.embed] });
        ids.push(slot.message.id);
      } else {
        const message = await channel.send({ embeds: [slot.embed] });
        sent.push(message);
        ids.push(message.id);
        await wait();
      }
    }
    const messages = {};
    slots.forEach(({ key }, i) => {
      messages[key] ||= { messageId: ids[i], channelId: channel.id, messageIds: [] };
      messages[key].messageIds.push(ids[i]);
    });
    await save(messages);
  } catch (error) {
    // L'ancienne liste reste en place ; on retire les envois partiels.
    for (const message of sent) await deleteMessage(message);
    throw error;
  }

  const kept = new Set(ids);
  const obsolete = new Map([...tracked, ...listed].filter(m => !kept.has(m.id)).map(m => [m.id, m]));
  let failed = 0;
  for (const message of obsolete.values()) {
    if (!await deleteMessage(message)) failed++;
  }
  return { rebuilt: !inPlace, count: ids.length, removed: obsolete.size - failed, failed };
}

module.exports = { syncDinoList, withPublishLock, FOOTER_PREFIX };
