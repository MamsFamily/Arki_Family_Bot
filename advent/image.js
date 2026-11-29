const { createCanvas, loadImage } = require('canvas');
const { parisDate } = require('./model');

function imageDimensions(buffer, png) {
  if (png && buffer.length >= 24) return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  let offset = 2;
  const frames = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  while (offset + 4 < buffer.length) {
    if (buffer[offset++] !== 0xff) break;
    while (buffer[offset] === 0xff) offset++;
    const marker = buffer[offset++];
    if (marker === 0xda || marker === 0xd9) break;
    if (offset + 2 > buffer.length) break;
    const length = buffer.readUInt16BE(offset);
    if (length < 2 || offset + length > buffer.length) break;
    if (frames.has(marker) && length >= 7) {
      return { height: buffer.readUInt16BE(offset + 3), width: buffer.readUInt16BE(offset + 5) };
    }
    offset += length;
  }
  throw new Error('Dimensions de photo introuvables.');
}

async function normalizeBackground(buffer) {
  const png = buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpeg = buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255;
  if (!png && !jpeg) throw new Error('La photo doit être un véritable fichier PNG ou JPEG.');
  // Check the header before decoding, to reject tiny compressed image bombs.
  const dimensions = imageDimensions(buffer, png);
  if (!dimensions.width || !dimensions.height || dimensions.width > 10000 || dimensions.height > 10000 ||
      dimensions.width * dimensions.height > 16000000) throw new Error('Photo trop grande : 16 millions de pixels maximum.');
  const image = await loadImage(buffer);
  if (!image.width || !image.height || image.width > 12000 || image.height > 12000) throw new Error('Dimensions de photo non prises en charge.');
  const ratio = Math.min(1, 1600 / image.width, 1200 / image.height);
  const canvas = createCanvas(Math.round(image.width * ratio), Math.round(image.height * ratio));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#17241f'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const normalized = canvas.toBuffer('image/jpeg', { quality: 0.78 });
  if (normalized.length > 1024 * 1024) throw new Error('Photo trop détaillée : réduis sa taille et réessaie (1 Mo après compression).');
  return normalized;
}

async function renderCalendar(config, background, date = new Date()) {
  const canvas = createCanvas(1200, 920);
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 1200, 920);
  gradient.addColorStop(0, '#102e2a'); gradient.addColorStop(1, '#071617');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 1200, 920);
  if (background) {
    const image = await loadImage(background);
    const scale = Math.max(1200 / image.width, 920 / image.height);
    ctx.drawImage(image, (1200 - image.width * scale) / 2, (920 - image.height * scale) / 2, image.width * scale, image.height * scale);
    ctx.fillStyle = 'rgba(0,0,0,.30)'; ctx.fillRect(0, 0, 1200, 920);
  }
  ctx.fillStyle = 'rgba(4,14,17,.72)'; ctx.fillRect(0, 0, 1200, 135);
  ctx.fillStyle = '#f7e4b8'; ctx.font = 'bold 39px sans-serif'; ctx.textAlign = 'center';
  const title = config.title.length > 47 ? config.title.slice(0, 46) + '…' : config.title;
  ctx.fillText(title, 600, 64, 1100);
  ctx.fillStyle = '#f9f4e9'; ctx.font = '20px sans-serif';
  ctx.fillText(`1–24 décembre ${config.year} · Une surprise par jour`, 600, 104);
  const today = parisDate(date);
  let day = 0;
  if (today.year > config.year || (today.year === config.year && today.month > 12)) day = 25;
  else if (today.year === config.year && today.month === 12) day = today.day;
  for (let i = 1; i <= 24; i++) {
    const x = 52 + ((i - 1) % 6) * 186;
    const y = 168 + Math.floor((i - 1) / 6) * 167;
    const past = i < day;
    const active = i === day && day <= 24;
    ctx.fillStyle = past ? 'rgba(55,62,65,.86)' : active ? 'rgba(142,99,33,.88)' : 'rgba(8,31,32,.73)';
    ctx.fillRect(x, y, 168, 146);
    ctx.lineWidth = active ? 4 : 1.5; ctx.strokeStyle = active ? '#ffe0a1' : 'rgba(240,223,180,.5)';
    ctx.strokeRect(x, y, 168, 146);
    ctx.fillStyle = past ? '#9fa7a7' : '#fff0cd';
    ctx.font = 'bold 46px sans-serif'; ctx.fillText(String(i).padStart(2, '0'), x + 84, y + 75);
    ctx.font = '15px sans-serif';
    ctx.fillText(past ? 'TERMINÉ' : active ? 'À OUVRIR' : 'DÉCEMBRE', x + 84, y + 113);
  }
  ctx.fillStyle = 'rgba(4,14,17,.8)'; ctx.fillRect(0, 855, 1200, 65);
  ctx.fillStyle = '#f5eddd'; ctx.font = '18px sans-serif';
  ctx.fillText('Ouverture via le bouton Discord · Heure de Paris · Les jours manqués sont perdus', 600, 894);
  return canvas.toBuffer('image/png');
}

module.exports = { renderCalendar, normalizeBackground };
