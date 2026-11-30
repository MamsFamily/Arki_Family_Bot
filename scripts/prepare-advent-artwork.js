// One-off preparation from the user-approved illustration. The runtime only
// needs the compact assets, not the uploaded original or an image-generation API.
const { createCanvas, loadImage } = require('canvas');
const fs = require('node:fs');
const path = require('node:path');

async function prepare() {
  const source = process.argv[2];
  if (!source) throw new Error('Usage: node scripts/prepare-advent-artwork.js <approved-image>');
  const image = await loadImage(source);
  const canvas = createCanvas(1024, 768);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0, 1024, 768);
  const destination = path.join(__dirname, '../assets/advent');
  fs.mkdirSync(destination, { recursive: true });
  fs.writeFileSync(path.join(destination, 'approved-calendar.jpg'), canvas.toBuffer('image/jpeg', { quality: 0.96 }));

  // Preserve the exact original blue and golden frame artwork. Only the small
  // centre containing the number/status is cleared for runtime text.
  for (const [name, x, y, top, bottom] of [
    ['blue-door', 774, 246, '#15233c', '#101b2e'],
    ['gold-door', 774, 344, '#68400c', '#412905'],
  ]) {
    // A little extra background on the blue replacement also removes the old
    // December 1 outer glow, rather than leaving an amber square behind.
    const bleed = name === 'blue-door' ? 8 : 0;
    const tile = createCanvas(128 + bleed * 2, 96 + bleed * 2);
    const pen = tile.getContext('2d');
    if (bleed) {
      // Keep the destination scenery, not the different sky behind row one.
      pen.drawImage(canvas, x - bleed, 344 - bleed, tile.width, tile.height, 0, 0, tile.width, tile.height);
      const pixels = pen.getImageData(0, 0, tile.width, tile.height);
      for (let row = 0; row < tile.height; row++) {
        for (let col = 0; col < tile.width; col++) {
          if (col >= 11 && col <= 134 && row >= 11 && row <= 100) continue;
          const offset = (row * tile.width + col) * 4;
          const [r, g, b] = pixels.data.subarray(offset, offset + 3);
          if (r > b * 1.3 && g > b * 1.05) {
            pixels.data[offset] = r * 0.4;
            pixels.data[offset + 1] = g * 0.5;
            pixels.data[offset + 2] = b * 0.7;
          }
        }
      }
      pen.putImageData(pixels, 0, 0);
      pen.save();
      pen.beginPath(); pen.roundRect(bleed + 2, bleed + 3, 122, 89, 12); pen.clip();
      pen.drawImage(canvas, x, y, 128, 96, bleed, bleed, 128, 96);
      pen.restore();
    } else {
      pen.drawImage(canvas, x, y, tile.width, tile.height, 0, 0, tile.width, tile.height);
    }
    pen.translate(bleed, bleed);
    const gradient = pen.createLinearGradient(0, 22, 0, 77);
    gradient.addColorStop(0, top); gradient.addColorStop(1, bottom);
    pen.fillStyle = gradient;
    // Feather the cleared patch to preserve surrounding flowers and filigree.
    for (let inset = 0; inset < 5; inset++) {
      pen.globalAlpha = (inset + 1) / 5;
      pen.fillRect(25 + inset, 23 + inset, 79 - 2 * inset, 52 - 2 * inset);
    }
    if (name === 'gold-door') {
      for (let inset = 0; inset < 3; inset++) {
        pen.globalAlpha = (inset + 1) / 3;
        pen.fillRect(7 + inset, 58 + inset, 114 - inset * 2, 16 - inset * 2);
      }
    }
    pen.globalAlpha = 1;
    fs.writeFileSync(path.join(destination, `${name}.png`), tile.toBuffer('image/png'));
  }
}

prepare().catch(error => { console.error(error.message); process.exitCode = 1; });
