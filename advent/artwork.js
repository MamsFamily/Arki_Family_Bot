const { createCanvas, loadImage } = require('canvas');
const path = require('node:path');
const { parisDate } = require('./model');

// Coordinates are in the approved 1024 × 768 illustration, not the Dashboard.
const APPROVED_ORDER = Object.freeze([
  24, 13, 8, 6, 22, 10,
  11, 18, 20, 14, 21, 1,
  2, 4, 3, 15, 17, 9,
  23, 12, 16, 19, 7, 5,
]);
const COLUMNS = [130, 261, 390, 518, 647, 774];
const ROWS = [246, 344, 440, 536];
let images;

function loadArtwork() {
  if (!images) {
    images = Promise.all(['approved-calendar.jpg', 'blue-door.png', 'gold-door.png']
      .map(name => loadImage(path.join(__dirname, '../assets/advent', name))))
      .catch(error => { images = null; throw error; });
  }
  return images;
}

function drawDoorText(ctx, number, x, y, active = false) {
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe59d';
  ctx.font = 'bold 33px serif';
  ctx.shadowColor = '#3b2108'; ctx.shadowBlur = 3;
  ctx.fillText(String(number).padStart(2, '0'), x + 64, y + 52);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fff5d6';
  ctx.font = active ? 'bold 8px sans-serif' : 'bold 10px sans-serif';
  ctx.fillText(active ? 'À OUVRIR AUJOURD’HUI' : 'SURPRISE', x + 64, y + 68, 112);
}

async function renderApprovedCalendar(config, date = new Date()) {
  const [art, blue, gold] = await loadArtwork();
  const canvas = createCanvas(1024, 768);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(art, 0, 0);
  const today = parisDate(date);
  const currentDay = today.year > config.year ? 25
    : today.year === config.year && today.month === 12 ? today.day : 0;

  // The source's golden case is December 1. Keep it pixel-for-pixel on that
  // date; on other dates restore a blue closed door before highlighting today.
  if (currentDay !== 1) {
    ctx.drawImage(blue, COLUMNS[5] - 8, ROWS[1] - 8);
    drawDoorText(ctx, 1, COLUMNS[5], ROWS[1]);
  }
  for (let index = 0; index < 24; index++) {
    const number = APPROVED_ORDER[index];
    const x = COLUMNS[index % 6], y = ROWS[Math.floor(index / 6)];
    if (number === currentDay && number !== 1) {
      ctx.save();
      ctx.shadowColor = '#ffbf36'; ctx.shadowBlur = 18;
      ctx.drawImage(gold, x, y);
      ctx.restore();
      drawDoorText(ctx, number, x, y, true);
    } else if (number < currentDay) {
      ctx.save();
      ctx.beginPath(); ctx.roundRect(x + 4, y + 5, 119, 85, 13); ctx.clip();
      ctx.fillStyle = 'rgba(6,16,28,.59)'; ctx.fillRect(x, y, 128, 96);
      // Do not imply that every player claimed a past day.
      ctx.fillStyle = '#15202d'; ctx.fillRect(x + 28, y + 57, 74, 17);
      ctx.fillStyle = '#e2d7b8'; ctx.textAlign = 'center'; ctx.font = 'bold 9px sans-serif';
      ctx.fillText('JOUR PASSÉ', x + 64, y + 68);
      ctx.restore();
    }
  }

  // Preserve the exact approved lettering for its default title/year.
  // Custom Dashboard settings must nevertheless remain functional.
  if (config.title !== 'Le calendrier de l’Avent Arki' || config.year !== 2026) {
    const shade = ctx.createLinearGradient(0, 170, 0, 238);
    shade.addColorStop(0, '#0d1624'); shade.addColorStop(1, '#101d29');
    ctx.fillStyle = shade; ctx.fillRect(211, 171, 604, 66);
    ctx.textAlign = 'center'; ctx.fillStyle = '#ffe29b'; ctx.font = 'bold 37px serif';
    ctx.fillText(config.title, 512, 205, 594);
    ctx.fillStyle = '#fff3d8'; ctx.font = '16px serif';
    ctx.fillText(`1–24 décembre ${config.year}  ·  Chaque jour, un cadeau à découvrir`, 512, 229, 594);
  }
  return canvas.toBuffer('image/png');
}

module.exports = { renderApprovedCalendar, APPROVED_ORDER };
