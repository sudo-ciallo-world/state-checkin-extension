(function attachGifExporter(root, factory) {
  const api = factory(root.ADHCScene);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ADHCGif = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createGifModule(sceneArg) {
  'use strict';

  function getScene() {
    if (sceneArg) return sceneArg;
    if (typeof require === 'function') {
      try { return require('./scene.js'); } catch { return null; }
    }
    return globalThis.ADHCScene || null;
  }

  /* ---------- 纯本地 GIF89a 编码器（256 色 Median Cut + 标准 LZW） ---------- */

  function buildPalette(frames, maxColors = 256) {
    const hist = new Uint32Array(32768);
    const frameStep = Math.max(1, Math.floor(frames.length / 8));
    for (let f = 0; f < frames.length; f += frameStep) {
      const data = frames[f];
      const pixelCount = data.length >> 2;
      const stride = Math.max(1, Math.floor(pixelCount / 18000));
      for (let p = 0; p < pixelCount; p += stride) {
        const i = p << 2;
        const idx = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
        hist[idx] += 1;
      }
    }

    const bins = [];
    for (let idx = 0; idx < 32768; idx += 1) {
      const count = hist[idx];
      if (!count) continue;
      bins.push({
        idx,
        r: (idx >> 10) & 31,
        g: (idx >> 5) & 31,
        b: idx & 31,
        count
      });
    }

    if (!bins.length) {
      const palette = new Uint8Array(256 * 3);
      return { palette, lut: new Uint8Array(32768) };
    }

    function makeBox(list) {
      let rMin = 31, rMax = 0, gMin = 31, gMax = 0, bMin = 31, bMax = 0, total = 0;
      for (const item of list) {
        if (item.r < rMin) rMin = item.r;
        if (item.r > rMax) rMax = item.r;
        if (item.g < gMin) gMin = item.g;
        if (item.g > gMax) gMax = item.g;
        if (item.b < bMin) bMin = item.b;
        if (item.b > bMax) bMax = item.b;
        total += item.count;
      }
      return { list, rMin, rMax, gMin, gMax, bMin, bMax, total };
    }

    const boxes = [makeBox(bins)];
    while (boxes.length < maxColors) {
      let bestIndex = -1;
      let bestScore = -1;
      for (let i = 0; i < boxes.length; i += 1) {
        const box = boxes[i];
        if (box.list.length <= 1) continue;
        const span = Math.max(box.rMax - box.rMin, box.gMax - box.gMin, box.bMax - box.bMin);
        if (span <= 0) continue;
        const score = span * Math.log2(box.total + 2);
        if (score > bestScore) {
          bestScore = score;
          bestIndex = i;
        }
      }
      if (bestIndex < 0) break;

      const box = boxes.splice(bestIndex, 1)[0];
      const rSpan = box.rMax - box.rMin;
      const gSpan = box.gMax - box.gMin;
      const bSpan = box.bMax - box.bMin;
      const channel = (gSpan >= rSpan && gSpan >= bSpan) ? 'g' : (rSpan >= bSpan ? 'r' : 'b');
      box.list.sort((a, b) => a[channel] - b[channel]);

      let acc = 0;
      const half = box.total / 2;
      let split = 1;
      for (let i = 0; i < box.list.length - 1; i += 1) {
        acc += box.list[i].count;
        split = i + 1;
        if (acc >= half) break;
      }
      boxes.push(makeBox(box.list.slice(0, split)), makeBox(box.list.slice(split)));
    }

    const palette = new Uint8Array(256 * 3);
    const palCount = Math.min(256, boxes.length);
    for (let i = 0; i < palCount; i += 1) {
      let rSum = 0, gSum = 0, bSum = 0, wSum = 0;
      for (const item of boxes[i].list) {
        rSum += ((item.r << 3) | (item.r >> 2)) * item.count;
        gSum += ((item.g << 3) | (item.g >> 2)) * item.count;
        bSum += ((item.b << 3) | (item.b >> 2)) * item.count;
        wSum += item.count;
      }
      palette[i * 3] = Math.round(rSum / wSum);
      palette[i * 3 + 1] = Math.round(gSum / wSum);
      palette[i * 3 + 2] = Math.round(bSum / wSum);
    }

    // 预建 RGB555 -> 调色板索引的稀疏缓存（-1 表示未计算，按需计算）
    const lut = new Int16Array(32768);
    lut.fill(-1);
    for (let i = 0; i < palCount; i += 1) {
      for (const item of boxes[i].list) {
        lut[item.idx] = i;
      }
    }

    return { palette, palCount, lut };
  }

  function mapFrameToIndices(rgba, palette, palCount, lut) {
    const pixelCount = rgba.length >> 2;
    const out = new Uint8Array(pixelCount);
    for (let p = 0; p < pixelCount; p += 1) {
      const i = p << 2;
      const r = rgba[i];
      const g = rgba[i + 1];
      const b = rgba[i + 2];
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      let idx = lut[key];
      if (idx < 0) {
        let best = 0;
        let bestDist = Infinity;
        for (let c = 0; c < palCount; c += 1) {
          const dr = r - palette[c * 3];
          const dg = g - palette[c * 3 + 1];
          const db = b - palette[c * 3 + 2];
          const dist = dr * dr + dg * dg + db * db;
          if (dist < bestDist) {
            bestDist = dist;
            best = c;
          }
        }
        lut[key] = best;
        idx = best;
      }
      out[p] = idx;
    }
    return out;
  }

  function lzwEncode(indices, minCodeSize = 8) {
    const clearCode = 1 << minCodeSize;
    const eoiCode = clearCode + 1;
    const maxCode = 4096;
    const hashSize = 8192;
    const hashMask = hashSize - 1;
    const hashKeys = new Int32Array(hashSize);
    const hashVals = new Int16Array(hashSize);

    function clearTable() {
      hashKeys.fill(-1);
    }

    const blocks = [];
    const block = new Uint8Array(256);
    let blockLen = 0;
    let bitBuf = 0;
    let bitCount = 0;

    function flushBlock() {
      if (!blockLen) return;
      const chunk = new Uint8Array(blockLen + 1);
      chunk[0] = blockLen;
      chunk.set(block.subarray(0, blockLen), 1);
      blocks.push(chunk);
      blockLen = 0;
    }

    function writeCode(code, size) {
      bitBuf |= code << bitCount;
      bitCount += size;
      while (bitCount >= 8) {
        block[blockLen++] = bitBuf & 0xff;
        bitBuf >>= 8;
        bitCount -= 8;
        if (blockLen === 255) flushBlock();
      }
    }

    let codeSize = minCodeSize + 1;
    let nextCode = eoiCode + 1;
    clearTable();
    writeCode(clearCode, codeSize);

    if (indices.length) {
      let prefix = indices[0];
      for (let i = 1; i < indices.length; i += 1) {
        const suffix = indices[i];
        const key = (prefix << 8) | suffix;
        let slot = ((key * 2654435761) >>> 19) & hashMask;
        let found = -1;
        while (hashKeys[slot] !== -1) {
          if (hashKeys[slot] === key) {
            found = hashVals[slot];
            break;
          }
          slot = (slot + 1) & hashMask;
        }
        if (found >= 0) {
          prefix = found;
        } else {
          writeCode(prefix, codeSize);
          if (nextCode < maxCode) {
            hashKeys[slot] = key;
            hashVals[slot] = nextCode;
            nextCode += 1;
            if (nextCode > (1 << codeSize) && codeSize < 12) {
              codeSize += 1;
            }
          } else {
            writeCode(clearCode, codeSize);
            clearTable();
            codeSize = minCodeSize + 1;
            nextCode = eoiCode + 1;
          }
          prefix = suffix;
        }
      }
      writeCode(prefix, codeSize);
    }

    writeCode(eoiCode, codeSize);
    if (bitCount > 0) {
      block[blockLen++] = bitBuf & 0xff;
      if (blockLen === 255) flushBlock();
    }
    flushBlock();

    let totalLen = 2; // minCodeSize + 0x00 block terminator
    for (const chunk of blocks) totalLen += chunk.length;
    const out = new Uint8Array(totalLen);
    out[0] = minCodeSize;
    let offset = 1;
    for (const chunk of blocks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    out[offset] = 0;
    return out;
  }

  function encodeGif(rgbaFrames, width, height, delayCs = 8) {
    if (!Array.isArray(rgbaFrames) || !rgbaFrames.length) {
      throw new Error('没有可编码的画面帧');
    }
    const { palette, palCount, lut } = buildPalette(rgbaFrames, 256);
    const parts = [];

    // Header + Logical Screen Descriptor (256-color Global Color Table)
    const header = new Uint8Array(13);
    header.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]); // GIF89a
    header[6] = width & 0xff;
    header[7] = (width >> 8) & 0xff;
    header[8] = height & 0xff;
    header[9] = (height >> 8) & 0xff;
    header[10] = 0xf7; // Global Color Table Flag=1, Color Res=7, Sort=0, Size=7 (256 colors)
    header[11] = 0x00; // Background color index
    header[12] = 0x00; // Pixel aspect ratio
    parts.push(header, palette);

    // NETSCAPE2.0 Application Extension for infinite looping
    parts.push(new Uint8Array([
      0x21, 0xff, 0x0b,
      0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30,
      0x03, 0x01, 0x00, 0x00, 0x00
    ]));

    const clampedDelay = Math.max(2, Math.min(65535, Math.round(delayCs)));
    for (const rgba of rgbaFrames) {
      // Graphic Control Extension
      parts.push(new Uint8Array([
        0x21, 0xf9, 0x04, 0x04,
        clampedDelay & 0xff, (clampedDelay >> 8) & 0xff,
        0x00, 0x00
      ]));
      // Image Descriptor
      parts.push(new Uint8Array([
        0x2c,
        0x00, 0x00, 0x00, 0x00,
        width & 0xff, (width >> 8) & 0xff,
        height & 0xff, (height >> 8) & 0xff,
        0x00
      ]));
      const indices = mapFrameToIndices(rgba, palette, palCount, lut);
      parts.push(lzwEncode(indices, 8));
    }

    // Trailer
    parts.push(new Uint8Array([0x3b]));

    let total = 0;
    for (const p of parts) total += p.length;
    const gif = new Uint8Array(total);
    let pos = 0;
    for (const p of parts) {
      gif.set(p, pos);
      pos += p.length;
    }
    return gif;
  }

  /* ---------- Canvas 2D 确定性状态天气画 + 宠物帧渲染器 ---------- */

  function alternate01(t, dur, delay = 0) {
    const phase = (((t - delay) / dur) % 2 + 2) % 2;
    const linear = phase <= 1 ? phase : 2 - phase;
    return 0.5 - 0.5 * Math.cos(linear * Math.PI);
  }

  function easeInOut(u) {
    return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
  }

  function walkOffsetX(cycPhase, d) {
    // 复刻 @keyframes walk（0%→0, 10%-25%→d*110, 35%-50%→d*30, 60%-75%→-d*90, 85%-100%→0）
    const p = cycPhase * 100;
    if (p < 10) return d * 110 * easeInOut(p / 10);
    if (p < 25) return d * 110;
    if (p < 35) return d * (110 + (30 - 110) * easeInOut((p - 25) / 10));
    if (p < 50) return d * 30;
    if (p < 60) return d * (30 + (-90 - 30) * easeInOut((p - 50) / 10));
    if (p < 75) return d * -90;
    if (p < 85) return d * (-90 * (1 - easeInOut((p - 75) / 10)));
    return 0;
  }

  function hopOffsetY(cycPhase, h) {
    // 复刻 @keyframes hopy：在每个 25% 区间的前 10% 跳两下（0-5%, 5-10%）
    const q = (cycPhase * 100) % 25;
    if (q >= 10 || h <= 0) return 0;
    const sub = (q % 5) / 5; // 0..1 一次起落
    return -h * Math.sin(sub * Math.PI);
  }

  function strokePath(ctx, d, style = '#1F2A44', width = 2.6) {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(new Path2D(d));
  }

  function fillPath(ctx, d, style) {
    ctx.fillStyle = style;
    ctx.fill(new Path2D(d));
  }

  const CLOUD_D = 'M0 34 C-4 16 18 6 34 16 C40 -6 80 -8 88 12 C108 2 130 18 122 38 C120 46 4 48 0 34 Z';
  const STAR_SPECS = [
    [40, 44, 8, 0], [150, 26, 6, -0.6], [236, 72, 8, -1.1], [328, 34, 6, -0.3],
    [452, 92, 8, -1.4], [196, 146, 6, -0.9], [470, 28, 6, -0.2], [296, 150, 8, -1.6]
  ];
  const WIND_SPECS = [
    ['M150 200 C 190 186, 220 214, 262 196 C 280 188, 276 176, 266 178', 0],
    ['M300 236 C 340 222, 372 250, 414 232', -0.5],
    ['M20 150 C 60 136, 92 166, 132 148 C 152 140, 148 126, 138 128', -0.9],
    ['M330 160 C 372 146, 404 176, 446 158 C 466 150, 462 136, 452 138', -0.3],
    ['M110 262 C 150 250, 180 276, 226 262', -1.2],
    ['M190 116 C 230 104, 260 130, 306 114 C 324 108, 320 96, 310 98', -0.7]
  ];
  const CLOUD_SPECS = [
    { minS: 1, x: 170, y: 50, sc: 0.7, dur: 9, delay: 0 },
    { minS: 2, x: 268, y: 98, sc: 0.85, dur: 11, delay: -3 },
    { minS: 3, x: 18, y: 94, sc: 1.0, dur: 8, delay: -5 },
    { minS: 4, x: 330, y: 18, sc: 1.25, dur: 10, delay: -2 },
    { minS: 4, x: 106, y: -4, sc: 1.45, dur: 12, delay: 0 }
  ];
  const LEAF_SPECS = [
    { minA: 4, x: 100, y: 220, fill: '#6FB46A', delay: 0 },
    { minA: 4, x: 88, y: 250, fill: '#8DBA5A', delay: -0.7 },
    { minA: 4, x: 110, y: 200, fill: '#6FB46A', delay: -1.3 },
    { minA: 5, x: 80, y: 236, fill: '#C9A65A', delay: -0.3 },
    { minA: 5, x: 120, y: 240, fill: '#6FB46A', delay: -1.0 },
    { minA: 5, x: 96, y: 206, fill: '#8DBA5A', delay: -0.5 }
  ];

  function drawScene500x440(ctx, data, sprite, tSec, loopDurSec = null) {
    const Scene = getScene();
    const f = data?.f ?? -1;
    const a = data?.a ?? -1;
    const s = data?.s ?? -1;
    const cup = Boolean(data?.cup);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, 500, 440);
    ctx.clip();

    // 天空
    ctx.fillStyle = a < 0 ? '#FAFAF6' : Scene.SKY[a];
    ctx.fillRect(0, 0, 500, 440);

    // 星星 & 月亮
    const starAlpha = a === 0 ? 1 : a === 1 ? 0.45 : 0;
    if (starAlpha > 0) {
      for (const [sx, sy, sr, delay] of STAR_SPECS) {
        const u = alternate01(tSec, 1.8, delay);
        const sc = 1 - 0.45 * u;
        ctx.save();
        ctx.globalAlpha = starAlpha * (1 - 0.75 * u);
        ctx.translate(sx, sy);
        ctx.scale(sc, sc);
        ctx.fillStyle = '#FFF6C8';
        ctx.beginPath();
        ctx.moveTo(0, -sr);
        ctx.lineTo(sr * 0.25, -sr * 0.25);
        ctx.lineTo(sr, 0);
        ctx.lineTo(sr * 0.25, sr * 0.25);
        ctx.lineTo(0, sr);
        ctx.lineTo(-sr * 0.25, sr * 0.25);
        ctx.lineTo(-sr, 0);
        ctx.lineTo(-sr * 0.25, -sr * 0.25);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
    const moonAlpha = a === 0 ? 1 : a === 1 ? 0.7 : 0;
    if (moonAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = moonAlpha;
      ctx.translate(86, 72);
      const moonD = 'M8 -30 C -18 -28, -30 8, -8 26 C 6 36, 24 30, 32 20 C 8 24, -6 8, -2 -10 C 0 -20, 4 -26, 8 -30 Z';
      fillPath(ctx, moonD, '#FFF1B8');
      strokePath(ctx, moonD);
      ctx.restore();
    }

    // 太阳
    if (f >= 0) {
      ctx.save();
      ctx.translate(380, Scene.SUNY[f]);
      ctx.scale(Scene.SUNK[f], Scene.SUNK[f]);

      if (f === 5) {
        const pulseScale = 1 + 0.14 * alternate01(tSec, 1.4, 0);
        ctx.save();
        ctx.scale(pulseScale, pulseScale);
        ctx.beginPath();
        ctx.arc(0, 0, 62, 0, Math.PI * 2);
        ctx.strokeStyle = '#FFD23F';
        ctx.lineWidth = 10;
        ctx.globalAlpha = 0.85;
        ctx.stroke();
        ctx.restore();
      }

      if (f >= 3) {
        ctx.save();
        if (f === 5) ctx.rotate((tSec / 9) * Math.PI * 2);
        if (f === 3) {
          strokePath(ctx, 'M50 0 L60 0 M35 35 L42 42 M0 50 L0 60 M-35 35 L-42 42 M-50 0 L-60 0 M-35 -35 L-42 -42 M0 -50 L0 -60 M35 -35 L42 -42');
        } else {
          strokePath(ctx, 'M52 0 L78 0 M37 37 L55 55 M0 52 L0 78 M-37 37 L-55 55 M-52 0 L-78 0 M-37 -37 L-55 -55 M0 -52 L0 -78 M37 -37 L55 -55 M48 20 L60 25 M20 48 L25 60 M-20 48 L-25 60 M-48 20 L-60 25 M-48 -20 L-60 -25 M-20 -48 L-25 -60 M20 -48 L25 -60 M48 -20 L60 -25', '#1F2A44', 3);
        }
        ctx.restore();
      }

      ctx.beginPath();
      ctx.arc(0, 0, 40, 0, Math.PI * 2);
      ctx.fillStyle = Scene.SUNC[f];
      ctx.fill();
      ctx.strokeStyle = '#1F2A44';
      ctx.lineWidth = 2.6;
      ctx.stroke();

      if (f <= 1) {
        strokePath(ctx, 'M-18 -4 Q-12 2 -6 -4 M6 -4 Q12 2 18 -4 M-5 14 Q0 16 5 14');
      } else if (f <= 3) {
        ctx.fillStyle = '#1F2A44';
        ctx.beginPath();
        ctx.arc(-11, -5, 3.2, 0, Math.PI * 2);
        ctx.arc(11, -5, 3.2, 0, Math.PI * 2);
        ctx.fill();
        strokePath(ctx, 'M-8 10 Q0 17 8 10');
      } else {
        strokePath(ctx, 'M-19 -2 Q-12 -11 -5 -2 M5 -2 Q12 -11 19 -2');
        fillPath(ctx, 'M-11 7 Q0 22 11 7 Z', '#1F2A44');
        ctx.save();
        ctx.globalAlpha = 0.75;
        ctx.fillStyle = '#FF9C8F';
        ctx.beginPath();
        ctx.arc(-23, 9, 5, 0, Math.PI * 2);
        ctx.arc(23, 9, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    // 阴暗遮罩
    if (s >= 0 && Scene.GLOOM[s] > 0) {
      ctx.save();
      ctx.globalAlpha = Scene.GLOOM[s];
      ctx.fillStyle = '#3A3F55';
      ctx.fillRect(0, 0, 500, 440);
      ctx.restore();
    }

    // 小鸟
    if (s === 0) {
      const u = alternate01(tSec, 3.4, 0);
      ctx.save();
      ctx.translate(34 * u, -12 * u);
      strokePath(ctx, 'M180 150 q7 -8 13 0 q6 -8 13 0 M216 126 q5 -6 10 0 q5 -6 10 0 M150 118 q4 -5 8 0 q4 -5 8 0');
      ctx.restore();
    }

    // 风线
    const windCount = a >= 0 ? Scene.WIND[a] : 0;
    const windDur = a >= 0 ? Scene.WDUR[a] : 3;
    for (let k = 0; k < windCount; k += 1) {
      const [wd, wDelay] = WIND_SPECS[k];
      const dx = -16 + 46 * alternate01(tSec, windDur, wDelay);
      ctx.save();
      ctx.translate(dx, 0);
      strokePath(ctx, wd);
      ctx.restore();
    }

    // 云
    const cloudFill = s < 0 ? '#FFFFFF' : Scene.CLOUD[s];
    for (const c of CLOUD_SPECS) {
      if (s < c.minS) continue;
      const dx = 20 * alternate01(tSec, c.dur, c.delay);
      ctx.save();
      ctx.translate(c.x + dx, c.y);
      ctx.scale(c.sc, c.sc);
      fillPath(ctx, CLOUD_D, cloudFill);
      strokePath(ctx, CLOUD_D);
      ctx.restore();
    }
    if (s === 5) {
      const dx = 20 * alternate01(tSec, 7, -4);
      for (const [cx, cy, sc] of [[-36, 26, 1.3], [372, 72, 1.1]]) {
        ctx.save();
        ctx.translate(cx + dx, cy);
        ctx.scale(sc, sc);
        fillPath(ctx, CLOUD_D, '#474B5C');
        strokePath(ctx, CLOUD_D);
        ctx.restore();
      }
    }

    // 雨与闪电
    if (s >= 4) {
      const u = (tSec / 0.6) % 1;
      ctx.save();
      ctx.translate(5 - 10 * u, -20 + 40 * u);
      strokePath(ctx, 'M60 150 l-6 16 M100 172 l-6 16 M140 140 l-6 16 M180 192 l-6 16 M220 152 l-6 16 M262 204 l-6 16 M300 160 l-6 16 M342 192 l-6 16 M380 142 l-6 16 M420 182 l-6 16 M462 152 l-6 16 M120 232 l-6 16 M240 252 l-6 16 M362 242 l-6 16 M442 262 l-6 16 M40 252 l-6 16', '#4A7DB8', 2.4);
      ctx.restore();
    }
    if (s === 5) {
      const u = (tSec / 0.42) % 1;
      ctx.save();
      ctx.translate(5 - 10 * u, -20 + 40 * u);
      strokePath(ctx, 'M30 120 l-12 22 M70 180 l-12 22 M110 110 l-12 22 M150 210 l-12 22 M190 130 l-12 22 M230 230 l-12 22 M270 120 l-12 22 M310 210 l-12 22 M350 110 l-12 22 M390 220 l-12 22 M430 120 l-12 22 M470 200 l-12 22 M90 270 l-12 22 M210 290 l-12 22 M330 270 l-12 22 M450 280 l-12 22 M50 60 l-12 22 M170 70 l-12 22 M290 60 l-12 22 M410 60 l-12 22', '#DCE8F7', 2.6);
      ctx.restore();

      const sp = (tSec / 2.6) % 1;
      const flashAlpha = (sp >= 0.64 && sp < 0.66) ? 0.6 : (sp >= 0.74 && sp < 0.76) ? 0.35 : 0;
      if (flashAlpha > 0) {
        ctx.save();
        ctx.globalAlpha = flashAlpha;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, 500, 440);
        ctx.restore();
      }
      strokePath(ctx, 'M300 66 L268 150 L300 146 L264 238', '#FFD23F', 9);
      strokePath(ctx, 'M300 66 L268 150 L300 146 L264 238', '#1F2A44', 2.6);
      strokePath(ctx, 'M118 62 L102 112 L122 110 L104 160', '#FFD23F', 6);
    }

    // 山坡 & 草
    fillPath(ctx, 'M-10 320 C 100 270, 220 300, 300 312 C 380 324, 440 290, 510 300 L510 450 L-10 450 Z', a < 0 ? '#E4EEDD' : Scene.HILL[a]);
    strokePath(ctx, 'M-10 320 C 100 270, 220 300, 300 312 C 380 324, 440 290, 510 300');
    strokePath(ctx, 'M30 336 l3 -9 l3 9 M150 318 l3 -9 l3 9 M300 334 l3 -9 l3 9 M450 316 l3 -9 l3 9 M206 390 l3 -9 l3 9 M372 396 l3 -9 l3 9 M96 404 l3 -9 l3 9', '#1F2A44', 2);

    // 太阳躲在山后了标注
    if (f === 0) {
      const noteInk = a >= 0 && a <= 1 ? '#F6F1DE' : '#1F2A44';
      ctx.save();
      ctx.fillStyle = noteInk;
      ctx.font = '22px "Long Cang", "KaiTi", cursive';
      ctx.fillText('太阳躲在山后了', 338, 380);
      strokePath(ctx, 'M424 360 C 434 348, 428 336, 414 326', noteInk, 2.2);
      ctx.restore();
    }

    // 水坑 & 涟漪
    if (s >= 4) {
      for (const [px, py, rx, ry, rcx, rrx, rry, delay] of [
        [140, 394, 44, 9, 148, 16, 4, 0],
        [410, 410, 34, 7, 402, 12, 3, -0.7]
      ]) {
        ctx.beginPath();
        ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#8FB3D9';
        ctx.fill();
        ctx.strokeStyle = '#1F2A44';
        ctx.lineWidth = 2.4;
        ctx.stroke();

        const u = (((tSec - delay) / 1.4) % 1 + 1) % 1;
        const sc = 0.4 + 1.0 * u;
        ctx.save();
        ctx.globalAlpha = 1 - u;
        ctx.beginPath();
        ctx.ellipse(rcx, py, rrx * sc, rry * sc, 0, 0, Math.PI * 2);
        ctx.strokeStyle = '#1F2A44';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }
    }

    // 树 & 落叶
    ctx.save();
    ctx.translate(70, 310);
    const bendDeg = a < 0 ? 0 : Scene.BEND[a];
    const gustDeg = a === 5 ? (-5 + 11 * alternate01(tSec, 0.45, 0)) : 0;
    ctx.rotate(((bendDeg + gustDeg) * Math.PI) / 180);
    ctx.translate(-70, -310);
    const treeD = 'M70 182 C 96 178, 118 200, 114 224 C 122 246, 102 270, 78 264 C 60 276, 30 264, 30 242 C 16 226, 28 196, 50 192 C 54 184, 62 182, 70 182 Z';
    if (a >= 0) {
      fillPath(ctx, treeD, a === 5 ? '#8DBA5A' : '#6FB46A');
      strokePath(ctx, 'M64 310 L66 258 M76 310 L74 258');
      strokePath(ctx, treeD);
    } else {
      ctx.save();
      ctx.setLineDash([6, 6]);
      strokePath(ctx, 'M64 310 L66 258 M76 310 L74 258', '#8E98B0', 2);
      strokePath(ctx, treeD, '#8E98B0', 2);
      ctx.restore();
    }
    ctx.restore();

    if (a >= 4) {
      const leafDur = a === 5 ? 1.3 : 2.2;
      for (const leaf of LEAF_SPECS) {
        if (a < leaf.minA) continue;
        const u = (((tSec - leaf.delay) / leafDur) % 1 + 1) % 1;
        const alpha = u < 0.1 ? u / 0.1 : Math.max(0, 1 - (u - 0.1) / 0.9);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(leaf.x + 400 * u, leaf.y - 70 * u);
        ctx.rotate((560 * u * Math.PI) / 180);
        fillPath(ctx, 'M0 0 q6 -7 13 0 q-7 7 -13 0 Z', leaf.fill);
        strokePath(ctx, 'M0 0 q6 -7 13 0 q-7 7 -13 0 Z', '#1F2A44', 1.6);
        ctx.restore();
      }
    }

    // 咖啡杯
    if (cup) {
      fillPath(ctx, 'M16 344 L20 376 L50 376 L54 344 Z', '#E9B48A');
      strokePath(ctx, 'M16 344 L20 376 L50 376 L54 344 Z M54 352 C 68 352, 68 368, 52 368');
      const su = (tSec / 1.6) % 1;
      const sa = su < 0.4 ? su / 0.4 : (1 - su) / 0.6;
      ctx.save();
      ctx.globalAlpha = sa;
      ctx.translate(0, 5 - 14 * su);
      strokePath(ctx, 'M26 336 C 22 328, 30 324 26 316 M42 336 C 38 328, 46 324 42 316', '#1F2A44', 2);
      ctx.restore();
    }

    // 宠物精灵图 + 唤醒度行为 + 雨伞/汗滴/Zzz
    if (sprite && sprite.img) {
      const stage = Math.max(0, Math.min(Scene.PET_HEIGHT.length - 1, sprite.stage ?? 0));
      const beat = a < 0 ? 3.2 : Scene.WP[a];
      const cyc = loopDurSec && loopDurSec > 0 ? loopDurSec : beat * 4;
      const cycPhase = (tSec % cyc) / cyc;
      const beatDur = loopDurSec && loopDurSec > 0 ? loopDurSec : beat;
      const beatPhase = (tSec % beatDur) / beatDur;
      const still = a === 0;
      const d = a < 0 ? 0.8 : Scene.WD[a];
      const h = a < 0 ? 5 : Scene.WH[a];
      const wx = still ? 0 : walkOffsetX(cycPhase, d);
      const hy = still ? 0 : hopOffsetY(cycPhase, h);
      const facing = (!still && cycPhase >= 0.25 && cycPhase < 0.75) ? -1 : 1;

      const petH = Math.round(168 * Scene.PET_HEIGHT[stage]);
      const petW = Math.round(sprite.frameW * petH / sprite.frameH);
      const shadowW = Math.round(petW * 0.62);
      const petX = 250 - petW / 2;
      const petY = 352 - petH;

      // 影子（随左右走动）
      ctx.save();
      ctx.translate(wx, 0);
      ctx.fillStyle = 'rgba(31, 42, 68, 0.2)';
      ctx.beginPath();
      ctx.ellipse(250, 345 + 7, shadowW / 2, 7, 0, 0, Math.PI * 2);
      ctx.fill();

      // 宠物主体（随左右走 + 上下跳）
      ctx.translate(petX, petY + hy);

      // 雨伞
      if (s >= 4) {
        ctx.save();
        const umbW = 120;
        const umbH = 70;
        const umbX = petW / 2 - 60;
        const umbY = -58;
        ctx.translate(umbX + umbW / 2, umbY + umbH);
        if (s === 5) {
          const u = alternate01(tSec, 1.1, 0);
          ctx.translate(-3 + 5 * u, 0);
          ctx.rotate(((-10 + 17 * u) * Math.PI) / 180);
        } else {
          const u = alternate01(tSec, 3.2, 0);
          ctx.rotate(((-3 + 6 * u) * Math.PI) / 180);
        }
        ctx.translate(-umbW / 2, -umbH);
        fillPath(ctx, 'M6 46 C 10 14, 110 14, 114 46 C 100 38, 88 38, 78 46 C 68 38, 52 38, 42 46 C 32 38, 18 38, 6 46 Z', '#FF9C8F');
        strokePath(ctx, 'M6 46 C 10 14, 110 14, 114 46 C 100 38, 88 38, 78 46 C 68 38, 52 38, 42 46 C 32 38, 18 38, 6 46 Z M60 20 L60 12 M60 42 L60 66');
        ctx.restore();
      }

      // 朝向 + 睡/困倾斜 + 精灵图帧
      ctx.save();
      ctx.translate(petW / 2, petH);
      if (facing < 0) ctx.scale(-1, 1);
      if (a === 0) {
        ctx.rotate((-13 * Math.PI) / 180);
        ctx.translate(0, 6);
      } else if (a === 1) {
        ctx.rotate((-6 * Math.PI) / 180);
        ctx.translate(0, 2);
      }
      const frameIndex = beatPhase < 0.4 ? Math.min(11, Math.floor((beatPhase / 0.4) * 12)) : 0;
      ctx.drawImage(
        sprite.img,
        frameIndex * sprite.frameW, 0, sprite.frameW, sprite.frameH,
        -petW / 2, -petH, petW, petH
      );
      ctx.restore();

      // 冒汗
      if (a === 5) {
        ctx.save();
        ctx.translate(petW * 0.14, petH * 0.06);
        ctx.scale(18 / 20, 25 / 28);
        fillPath(ctx, 'M10 2 C 14 10, 18 14, 18 19 C 18 24, 14 27, 10 27 C 6 27, 2 24, 2 19 C 2 14, 6 10, 10 2 Z', '#BFE3FF');
        strokePath(ctx, 'M10 2 C 14 10, 18 14, 18 19 C 18 24, 14 27, 10 27 C 6 27, 2 24, 2 19 C 2 14, 6 10, 10 2 Z', '#1F2A44', 2);
        ctx.restore();
      }

      // Z z z
      if (a === 0 || a === 1) {
        const zu = (tSec / 2.4) % 1;
        const za = zu < 0.3 ? zu / 0.3 : (1 - zu) / 0.7;
        ctx.save();
        ctx.globalAlpha = za;
        ctx.fillStyle = '#F6F1DE';
        ctx.font = `${a === 0 ? 34 : 24}px "Long Cang", "KaiTi", cursive`;
        ctx.fillText(a === 0 ? 'Z z z' : 'z z', petW - 12 + 16 * zu, -8 + 8 - 26 * zu);
        ctx.restore();
      }

      ctx.restore();
    }

    ctx.restore();
  }

  function truncateLine(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let out = text;
    while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
      out = out.slice(0, -1);
    }
    return `${out}…`;
  }

  function drawPolaroidFrame(ctx, canvasW, canvasH, sceneW, sceneH, pad, data, sprite, record, petSnap, tSec, loopDurSec) {
    const Scene = getScene();
    // 拍立得白卡底色
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvasW, canvasH);

    // 内层天气+宠物场景
    ctx.save();
    ctx.translate(pad, pad);
    ctx.scale(sceneW / 500, sceneH / 440);
    drawScene500x440(ctx, data, sprite, tSec, loopDurSec);
    ctx.restore();

    // 内框和外框手绘深蓝线
    ctx.strokeStyle = '#1F2A44';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(pad + 0.5, pad + 0.5, sceneW - 1, sceneH - 1);
    ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, canvasW - 3, canvasH - 3);

    // 底部落款（日期时间 + 宠物 + 天气描述）
    const t = new Date(record?.actualTime || Date.now());
    const valid = Number.isFinite(t.getTime());
    const stamp = valid
      ? `${String(t.getMonth() + 1).padStart(2, '0')}/${String(t.getDate()).padStart(2, '0')} ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`
      : String(record?.date || '');
    const petLabel = petSnap?.name ? `${petSnap.name}${petSnap.stageName ? `·${petSnap.stageName}` : ''}` : '';
    const line1 = petLabel ? `${stamp}  ${petLabel}` : stamp;
    const words = Scene.sceneWords(data);
    const line2 = data.cup ? (words ? `${words}，配一杯咖啡` : '一杯咖啡') : words;

    ctx.fillStyle = '#1F2A44';
    ctx.textBaseline = 'top';
    ctx.font = '18px "Long Cang", "ZCOOL KuaiLe", "KaiTi", sans-serif';
    ctx.fillText(truncateLine(ctx, line1, sceneW - 4), pad + 2, pad + sceneH + 10);

    if (line2) {
      ctx.fillStyle = '#5B6683';
      ctx.font = '15px "Long Cang", "ZCOOL KuaiLe", "KaiTi", sans-serif';
      ctx.fillText(truncateLine(ctx, line2, sceneW - 4), pad + 2, pad + sceneH + 34);
    }
  }

  function loadImageElement(src) {
    return new Promise(resolve => {
      if (!src || typeof Image === 'undefined') {
        resolve(null);
        return;
      }
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  async function exportRecordGif(record, petSnap, options = {}) {
    const Scene = getScene();
    const data = Scene.extractSceneData(record);
    const fps = options.fps || 12;
    const beat = data.a < 0 ? 3.2 : Scene.WP[data.a];
    // 睡着(5s)截取 3.2s 即可播完完整 12 帧 + Zzz；其余取完整一拍（2.8–4.0s），保证画面顺滑且体积克制
    const durationSec = options.durationSec || Math.min(4.0, Math.max(2.8, beat));
    const frameCount = Math.max(12, Math.round(durationSec * fps));
    const delayCs = Math.max(4, Math.round(100 / fps));

    const pad = 12;
    const sceneW = options.sceneWidth || 360;
    const sceneH = Math.round(sceneW * 440 / 500);
    const footerH = 60;
    const canvasW = sceneW + pad * 2;
    const canvasH = sceneH + pad + footerH;

    let sprite = null;
    if (petSnap?.key) {
      const img = await loadImageElement(Scene.sheetUrl(petSnap.key));
      if (img) {
        sprite = {
          img,
          frameW: img.naturalWidth / 12,
          frameH: img.naturalHeight,
          stage: petSnap.stage ?? 0
        };
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const frames = [];
    for (let i = 0; i < frameCount; i += 1) {
      const tSec = i / fps;
      drawPolaroidFrame(ctx, canvasW, canvasH, sceneW, sceneH, pad, data, sprite, record, petSnap, tSec, durationSec);
      const imageData = ctx.getImageData(0, 0, canvasW, canvasH);
      frames.push(imageData.data);
      if (i % 6 === 5) {
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }

    const bytes = encodeGif(frames, canvasW, canvasH, delayCs);
    const t = new Date(record?.actualTime || Date.now());
    const valid = Number.isFinite(t.getTime());
    const stamp = valid
      ? `${t.getFullYear()}${String(t.getMonth() + 1).padStart(2, '0')}${String(t.getDate()).padStart(2, '0')}-${String(t.getHours()).padStart(2, '0')}${String(t.getMinutes()).padStart(2, '0')}`
      : String(record?.date || 'photo');
    const petPart = petSnap?.id ? `-${petSnap.id}` : '';
    const filename = `attention-photo-${stamp}${petPart}.gif`;

    return {
      bytes,
      blob: new Blob([bytes], { type: 'image/gif' }),
      filename,
      width: canvasW,
      height: canvasH,
      frames: frameCount
    };
  }

  return {
    encodeGif,
    buildPalette,
    lzwEncode,
    drawScene500x440,
    exportRecordGif
  };
});
