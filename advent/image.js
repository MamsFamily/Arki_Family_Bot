const { createCanvas, loadImage } = require('canvas');
const { createHash } = require('node:crypto');
const { parisDate } = require('./model');
const { renderApprovedCalendar } = require('./artwork');

const CALENDAR_STYLE = 'approved-tropical-christmas-1';

// Seeded by the edition, not the date/revision: doors never move at midnight
// or when an administrator changes a gift.
function calendarOrder(year) {
  return Array.from({ length: 24 }, (_, i) => i + 1).sort((a, b) => {
    const key = day => createHash('sha256').update(`arki-advent:${year}:${day}`).digest('hex');
    return key(a).localeCompare(key(b)) || a - b;
  });
}

function rounded(ctx, x, y, width, height, radius = 14) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
}

function star(ctx, x, y, size) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const angle = i * Math.PI / 4;
    const radius = i % 2 ? size / 3 : size;
    ctx.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
  }
  ctx.closePath(); ctx.fill();
}

function decorations(ctx) {
  // Deterministic snowfall keeps previews and the daily public image consistent.
  for (let i = 0; i < 100; i++) {
    const x = (i * 193 + 29) % 1200, y = (i * 137 + 19) % 920;
    ctx.fillStyle = `rgba(255,247,224,${i % 3 === 0 ? 0.5 : 0.2})`;
    ctx.beginPath(); ctx.arc(x, y, 1 + i % 3, 0, Math.PI * 2); ctx.fill();
  }
  ctx.strokeStyle = '#3f6952'; ctx.lineWidth = 10;
  ctx.beginPath(); ctx.moveTo(0, 12); ctx.quadraticCurveTo(600, 91, 1200, 12); ctx.stroke();
  for (let i = 0; i < 25; i++) {
    const x = i * 50, y = 12 + 39 * (1 - ((x - 600) / 600) ** 2);
    ctx.fillStyle = i % 3 === 0 ? '#d37766' : '#ffe3a0';
    ctx.save(); ctx.shadowBlur = 14; ctx.shadowColor = ctx.fillStyle;
    ctx.beginPath(); ctx.arc(x, y + 5, 4, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
}

function giftDoor(ctx, number, index, day) {
  const x = 52 + (index % 6) * 186, y = 178 + Math.floor(index / 6) * 164;
  const past = number < day, active = number === day && day <= 24;
  const colors = [['#88404a', '#54202f'], ['#285d50', '#163d36'], ['#3b5269', '#25384d']];
  const palette = colors[index % 3];
  ctx.save();
  if (active) { ctx.shadowColor = '#f5cc75'; ctx.shadowBlur = 23; }
  else { ctx.shadowColor = '#0008'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 5; }
  const fill = ctx.createLinearGradient(x, y, x + 168, y + 142);
  fill.addColorStop(0, past ? '#344244' : active ? '#b88034' : palette[0]);
  fill.addColorStop(1, past ? '#233234' : active ? '#795025' : palette[1]);
  ctx.fillStyle = fill; rounded(ctx, x, y, 168, 142); ctx.fill();
  ctx.restore();
  ctx.save();
  rounded(ctx, x, y, 168, 142); ctx.clip();
  ctx.fillStyle = past ? '#ffffff08' : '#f9d59312';
  ctx.fillRect(x + 76, y, 16, 142); ctx.fillRect(x, y + 28, 168, 11);
  // A small ribbon bow above the number.
  ctx.strokeStyle = past ? '#7d8c84' : '#ecd0a0'; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + 84, y + 30);
  ctx.bezierCurveTo(x + 40, y + 8, x + 66, y - 1, x + 84, y + 30);
  ctx.bezierCurveTo(x + 102, y - 1, x + 128, y + 8, x + 84, y + 30);
  ctx.stroke();
  ctx.fillStyle = past ? '#8e9b90' : '#f4d59b';
  star(ctx, x + 19, y + 53, 4); star(ctx, x + 148, y + 90, 5);
  ctx.restore();
  ctx.lineWidth = active ? 3 : 1;
  ctx.strokeStyle = active ? '#ffe6a8' : past ? '#8b9b8755' : '#f3d99b88';
  rounded(ctx, x, y, 168, 142); ctx.stroke();
  ctx.setLineDash([3, 4]); ctx.lineWidth = 1; ctx.strokeStyle = '#f6dcac44';
  rounded(ctx, x + 7, y + 7, 154, 128, 10); ctx.stroke(); ctx.setLineDash([]);
  ctx.textAlign = 'center'; ctx.fillStyle = past ? '#a4b2a7' : '#fff3d6';
  ctx.font = 'bold 47px serif'; ctx.fillText(String(number).padStart(2, '0'), x + 84, y + 91);
  ctx.font = active ? 'bold 13px sans-serif' : '12px sans-serif';
  ctx.fillText(past ? 'JOUR PASSÉ' : active ? 'À OUVRIR AUJOURD’HUI' : 'SURPRISE', x + 84, y + 121, 151);
}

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
  if (!background) return renderApprovedCalendar(config, date);
  const canvas = createCanvas(1200, 920);
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 1200, 920);
  gradient.addColorStop(0, '#173d36'); gradient.addColorStop(1, '#091d24');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 1200, 920);
  if (background) {
    const image = await loadImage(background);
    const scale = Math.max(1200 / image.width, 920 / image.height);
    ctx.drawImage(image, (1200 - image.width * scale) / 2, (920 - image.height * scale) / 2, image.width * scale, image.height * scale);
    ctx.fillStyle = 'rgba(0,0,0,.30)'; ctx.fillRect(0, 0, 1200, 920);
  }
  decorations(ctx);
  ctx.fillStyle = '#e7c888'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('ARKI FAMILY  ·  LA MAGIE DE NOËL', 600, 76);
  ctx.fillStyle = '#f7e4b8'; ctx.font = 'bold 39px serif';
  const title = config.title.length > 47 ? config.title.slice(0, 46) + '…' : config.title;
  ctx.fillText(title, 600, 120, 1100);
  ctx.fillStyle = '#e5ddc9'; ctx.font = '17px sans-serif';
  ctx.fillText(`1–24 décembre ${config.year}  ·  Chaque jour, un cadeau à découvrir`, 600, 151);
  const today = parisDate(date);
  let day = 0;
  if (today.year > config.year || (today.year === config.year && today.month > 12)) day = 25;
  else if (today.year === config.year && today.month === 12) day = today.day;
  calendarOrder(config.year).forEach((number, index) => giftDoor(ctx, number, index, day));
  ctx.textAlign = 'center';
  ctx.strokeStyle = '#d9b87466'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(340, 839); ctx.lineTo(860, 839); ctx.stroke();
  ctx.fillStyle = '#f5e1b2'; ctx.font = '19px serif';
  ctx.fillText('Un petit rendez-vous de Noël, rien que pour vous', 600, 869);
  ctx.fillStyle = '#d1d8ce'; ctx.font = '15px sans-serif';
  ctx.fillText('Ouvre ta case avec le bouton Discord · Heure de Paris · Aucun rattrapage', 600, 900);
  return canvas.toBuffer('image/png');
}

module.exports = { renderCalendar, normalizeBackground, calendarOrder, CALENDAR_STYLE };
