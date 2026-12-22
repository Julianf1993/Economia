// =========================================================
// OFFLINE QR CODE GENERATOR (ZERO DEPENDENCIES, BYTE MODE, ECC M, V1-V10)
// Keeps invite URLs 100% private (never sent to external QR APIs)
// =========================================================
(function (global) {
  'use strict';

  // GF(256) with primitive polynomial 0x11D
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) {
      GF_EXP[i] = GF_EXP[i - 255];
    }
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGeneratorPoly(ecLen) {
    let poly = [1];
    for (let i = 0; i < ecLen; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsComputeEc(dataBytes, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const rem = new Uint8Array(ecLen);
    for (let i = 0; i < dataBytes.length; i++) {
      const factor = dataBytes[i] ^ rem[0];
      for (let j = 0; j < ecLen - 1; j++) {
        rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
      }
      rem[ecLen - 1] = gfMul(gen[ecLen], factor);
    }
    return rem;
  }

  // ECC Level M specs for Versions 1..10: [ecPerBlock, [blockDataLengths...]]
  const VERSION_M_SPECS = [
    null,
    [10, [16]],
    [16, [28]],
    [26, [44]],
    [18, [32, 32]],
    [24, [43, 43]],
    [16, [27, 27, 27, 27]],
    [18, [31, 31, 31, 31]],
    [22, [38, 38, 39, 39]],
    [22, [36, 36, 36, 37, 37]],
    [26, [43, 43, 43, 43, 44]]
  ];

  const ALIGN_POS = [
    null,
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50]
  ];

  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(String(str));
    }
    const s = unescape(encodeURIComponent(String(str)));
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  function pickVersion(byteLen) {
    for (let v = 1; v <= 10; v++) {
      const dataCap = VERSION_M_SPECS[v][1].reduce((a, b) => a + b, 0);
      const countBits = v <= 9 ? 8 : 16;
      const maxBits = dataCap * 8;
      if (4 + countBits + byteLen * 8 <= maxBits) return v;
    }
    throw new Error('Texto demasiado largo para generar el código QR.');
  }

  function buildDataCodewords(bytes, version) {
    const totalData = VERSION_M_SPECS[version][1].reduce((a, b) => a + b, 0);
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };

    // Byte mode indicator: 0100
    pushBits(0b0100, 4);
    pushBits(bytes.length, version <= 9 ? 8 : 16);
    for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

    // Terminator up to 4 zero bits
    const maxBits = totalData * 8;
    const termLen = Math.min(4, maxBits - bits.length);
    for (let i = 0; i < termLen; i++) bits.push(0);

    // Pad to byte boundary
    while (bits.length % 8 !== 0) bits.push(0);

    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      codewords.push(b);
    }

    // Pad alternating 0xEC, 0x11
    let padIdx = 0;
    while (codewords.length < totalData) {
      codewords.push(padIdx % 2 === 0 ? 0xec : 0x11);
      padIdx++;
    }
    return codewords;
  }

  function interleaveBlocks(dataCw, version) {
    const [ecLen, blockLens] = VERSION_M_SPECS[version];
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let i = 0; i < blockLens.length; i++) {
      const len = blockLens[i];
      const blk = dataCw.slice(offset, offset + len);
      offset += len;
      dataBlocks.push(blk);
      ecBlocks.push(rsComputeEc(blk, ecLen));
    }

    const out = [];
    const maxDataLen = Math.max(...blockLens);
    for (let i = 0; i < maxDataLen; i++) {
      for (let b = 0; b < dataBlocks.length; b++) {
        if (i < dataBlocks[b].length) out.push(dataBlocks[b][i]);
      }
    }
    for (let i = 0; i < ecLen; i++) {
      for (let b = 0; b < ecBlocks.length; b++) {
        out.push(ecBlocks[b][i]);
      }
    }
    return out;
  }

  function computeFormatBits(maskIdx) {
    // ECC Level M = 00
    const data = (0b00 << 3) | (maskIdx & 7);
    let rem = data << 10;
    for (let i = 14; i >= 10; i--) {
      if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function computeVersionBits(version) {
    let rem = version << 12;
    for (let i = 17; i >= 12; i--) {
      if ((rem >> i) & 1) rem ^= 0x1f25 << (i - 12);
    }
    return (version << 12) | rem;
  }

  function maskFn(maskIdx, r, c) {
    switch (maskIdx) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return false;
    }
  }

  function createBaseMatrix(version) {
    const size = version * 4 + 17;
    const mod = Array.from({ length: size }, () => new Uint8Array(size));
    const fixed = Array.from({ length: size }, () => new Uint8Array(size));

    const setFixed = (r, c, dark) => {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      mod[r][c] = dark ? 1 : 0;
      fixed[r][c] = 1;
    };

    const drawFinder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = r0 + dr;
          const c = c0 + dc;
          if (r < 0 || c < 0 || r >= size || c >= size) continue;
          const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const isBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const isCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setFixed(r, c, inOuter && (isBorder || isCore));
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Alignment patterns
    const pos = ALIGN_POS[version];
    for (let i = 0; i < pos.length; i++) {
      for (let j = 0; j < pos.length; j++) {
        const cr = pos[i];
        const cc = pos[j];
        if (fixed[cr][cc]) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dist = Math.max(Math.abs(dr), Math.abs(dc));
            setFixed(cr + dr, cc + dc, dist === 0 || dist === 2);
          }
        }
      }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      if (!fixed[6][i]) setFixed(6, i, i % 2 === 0);
      if (!fixed[i][6]) setFixed(i, 6, i % 2 === 0);
    }

    // Reserve format info & dark module
    setFixed(size - 8, 8, true);
    for (let i = 0; i <= 8; i++) {
      if (!fixed[8][i]) setFixed(8, i, false);
      if (!fixed[i][8]) setFixed(i, 8, false);
    }
    for (let i = size - 8; i < size; i++) {
      if (!fixed[8][i]) setFixed(8, i, false);
      if (!fixed[i][8]) setFixed(i, 8, false);
    }

    // Version info for V >= 7
    if (version >= 7) {
      const vBits = computeVersionBits(version);
      for (let i = 0; i < 18; i++) {
        const dark = ((vBits >> i) & 1) === 1;
        const a = size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        setFixed(a, b, dark);
        setFixed(b, a, dark);
      }
    }

    return { size, mod, fixed };
  }

  function applyFormatInfo(mod, size, maskIdx) {
    const bits = computeFormatBits(maskIdx);
    const getBit = i => ((bits >> i) & 1) === 1;

    for (let i = 0; i <= 5; i++) mod[8][i] = getBit(14 - i) ? 1 : 0;
    mod[8][7] = getBit(8) ? 1 : 0;
    mod[8][8] = getBit(7) ? 1 : 0;
    mod[7][8] = getBit(6) ? 1 : 0;
    for (let i = 0; i <= 5; i++) mod[5 - i][8] = getBit(5 - i) ? 1 : 0;

    for (let i = 0; i <= 6; i++) mod[size - 1 - i][8] = getBit(14 - i) ? 1 : 0;
    for (let i = 0; i <= 7; i++) mod[8][size - 8 + i] = getBit(7 - i) ? 1 : 0;
    mod[size - 8][8] = 1;
  }

  function scorePenalty(mod, size) {
    let score = 0;
    // Rule 1: runs of 5+
    for (let r = 0; r < size; r++) {
      let run = 1;
      for (let c = 1; c < size; c++) {
        if (mod[r][c] === mod[r][c - 1]) run++;
        else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    for (let c = 0; c < size; c++) {
      let run = 1;
      for (let r = 1; r < size; r++) {
        if (mod[r][c] === mod[r - 1][c]) run++;
        else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    // Rule 2: 2x2 blocks
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = mod[r][c];
        if (v === mod[r][c + 1] && v === mod[r + 1][c] && v === mod[r + 1][c + 1]) {
          score += 3;
        }
      }
    }
    // Rule 3: finder-like patterns
    const checkLine = arr => {
      for (let i = 0; i <= arr.length - 11; i++) {
        const p1 = arr[i] === 1 && arr[i + 1] === 0 && arr[i + 2] === 1 && arr[i + 3] === 1 && arr[i + 4] === 1 && arr[i + 5] === 0 && arr[i + 6] === 1 && arr[i + 7] === 0 && arr[i + 8] === 0 && arr[i + 9] === 0 && arr[i + 10] === 0;
        const p2 = arr[i] === 0 && arr[i + 1] === 0 && arr[i + 2] === 0 && arr[i + 3] === 0 && arr[i + 4] === 1 && arr[i + 5] === 0 && arr[i + 6] === 1 && arr[i + 7] === 1 && arr[i + 8] === 1 && arr[i + 9] === 0 && arr[i + 10] === 1;
        if (p1 || p2) score += 40;
      }
    };
    for (let r = 0; r < size; r++) checkLine(mod[r]);
    for (let c = 0; c < size; c++) {
      const col = new Uint8Array(size);
      for (let r = 0; r < size; r++) col[r] = mod[r][c];
      checkLine(col);
    }
    // Rule 4: dark ratio balance
    let darkCount = 0;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) darkCount += mod[r][c];
    }
    const pct = (darkCount * 100) / (size * size);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return score;
  }

  function encode(text) {
    const bytes = utf8Bytes(text);
    const version = pickVersion(bytes.length);
    const dataCw = buildDataCodewords(bytes, version);
    const fullCw = interleaveBlocks(dataCw, version);
    const { size, mod: baseMod, fixed } = createBaseMatrix(version);

    const bits = [];
    for (let i = 0; i < fullCw.length; i++) {
      for (let b = 7; b >= 0; b--) bits.push((fullCw[i] >> b) & 1);
    }

    // Place data bits in zig-zag columns
    const dataMod = baseMod.map(row => new Uint8Array(row));
    let bitIdx = 0;
    let goingUp = true;
    for (let col = size - 1; col >= 0; col -= 2) {
      if (col === 6) col--;
      for (let step = 0; step < size; step++) {
        const r = goingUp ? size - 1 - step : step;
        for (let dc = 0; dc < 2; dc++) {
          const c = col - dc;
          if (c < 0 || fixed[r][c]) continue;
          dataMod[r][c] = bitIdx < bits.length ? bits[bitIdx++] : 0;
        }
      }
      goingUp = !goingUp;
    }

    let bestScore = Infinity;
    let bestMod = null;
    for (let maskIdx = 0; maskIdx < 8; maskIdx++) {
      const candidate = dataMod.map((row, r) => {
        const out = new Uint8Array(size);
        for (let c = 0; c < size; c++) {
          out[c] = !fixed[r][c] && maskFn(maskIdx, r, c) ? (row[c] ^ 1) : row[c];
        }
        return out;
      });
      applyFormatInfo(candidate, size, maskIdx);
      const s = scorePenalty(candidate, size);
      if (s < bestScore) {
        bestScore = s;
        bestMod = candidate;
      }
    }

    return { version, size, modules: bestMod };
  }

  function renderSvg(text, sizePx = 220) {
    const { size, modules } = encode(text);
    const margin = 4;
    const total = size + margin * 2;
    const paths = [];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (modules[r][c]) {
          paths.push(`M${c + margin},${r + margin}h1v1h-1z`);
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${sizePx}" height="${sizePx}" shape-rendering="crispEdges" role="img" aria-label="Código QR de invitación"><rect width="${total}" height="${total}" fill="#FFFFFF"/><path d="${paths.join('')}" fill="#0F172A"/></svg>`;
  }

  function renderCanvas(text, canvas, sizePx = 240) {
    const { size, modules } = encode(text);
    const margin = 4;
    const total = size + margin * 2;
    const scale = Math.max(4, Math.floor(sizePx / total));
    const px = total * scale;
    canvas.width = px;
    canvas.height = px;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, px, px);
    ctx.fillStyle = '#0F172A';
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (modules[r][c]) {
          ctx.fillRect((c + margin) * scale, (r + margin) * scale, scale, scale);
        }
      }
    }
  }

  global.QRCodeGen = { encode, renderSvg, renderCanvas };
})(typeof window !== 'undefined' ? window : globalThis);
