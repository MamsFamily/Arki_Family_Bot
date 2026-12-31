// Quantité saisie librement : « 15000 » ou « 15 000 ». Retourne null si invalide.
function parseGiveawayQuantity(raw) {
  const digits = String(raw ?? '').replace(/\s/g, '');
  if (!/^\d+$/.test(digits)) return null;
  const quantity = Number(digits);
  return Number.isSafeInteger(quantity) && quantity >= 1 ? quantity : null;
}

module.exports = { parseGiveawayQuantity };
