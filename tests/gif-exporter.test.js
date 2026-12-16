const test = require('node:test');
const assert = require('node:assert/strict');

const gif = require('../gif-exporter.js');

function makeSolidRgba(w, h, r, g, b, stripeR = 255, stripeG = 200, stripeB = 60) {
  const buf = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = (y * w + x) * 4;
      const onStripe = (x + y) % 9 < 3;
      buf[idx] = onStripe ? stripeR : r;
      buf[idx + 1] = onStripe ? stripeG : g;
      buf[idx + 2] = onStripe ? stripeB : b;
      buf[idx + 3] = 255;
    }
  }
  return buf;
}

test('encodeGif produces valid GIF89a animated binary with NETSCAPE2.0 loop and trailer', () => {
  const w = 32;
  const h = 24;
  const frames = [
    makeSolidRgba(w, h, 46, 47, 94),
    makeSolidRgba(w, h, 154, 207, 243),
    makeSolidRgba(w, h, 255, 143, 107)
  ];
  const bytes = gif.encodeGif(frames, w, h, 8);
  assert.equal(Buffer.from(bytes.subarray(0, 6)).toString('ascii'), 'GIF89a');
  assert.equal(bytes[6] | (bytes[7] << 8), w);
  assert.equal(bytes[8] | (bytes[9] << 8), h);
  assert.ok(Buffer.from(bytes).includes(Buffer.from('NETSCAPE2.0', 'ascii')));
  assert.equal(bytes[bytes.length - 1], 0x3b);
});
