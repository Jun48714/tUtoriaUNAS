/**
 * Codificador ISO/IEC 18004 de códigos QR en modo Byte con corrección de errores nivel M
 * (versiones 1 a 8, hasta 152 bytes UTF-8). Sin dependencias externas.
 */

export interface QrMatrix {
  version: number;
  size: number;
  modules: boolean[][];
}

interface VersionSpec {
  version: number;
  dataCodewords: number;
  eccPerBlock: number;
  groups: ReadonlyArray<{ blocks: number; dataPerBlock: number }>;
  alignments: readonly number[];
  versionBits?: number;
}

const SPECS: readonly VersionSpec[] = [
  {
    version: 1,
    dataCodewords: 16,
    eccPerBlock: 10,
    groups: [{ blocks: 1, dataPerBlock: 16 }],
    alignments: [],
  },
  {
    version: 2,
    dataCodewords: 28,
    eccPerBlock: 16,
    groups: [{ blocks: 1, dataPerBlock: 28 }],
    alignments: [6, 18],
  },
  {
    version: 3,
    dataCodewords: 44,
    eccPerBlock: 26,
    groups: [{ blocks: 1, dataPerBlock: 44 }],
    alignments: [6, 22],
  },
  {
    version: 4,
    dataCodewords: 64,
    eccPerBlock: 18,
    groups: [{ blocks: 2, dataPerBlock: 32 }],
    alignments: [6, 26],
  },
  {
    version: 5,
    dataCodewords: 86,
    eccPerBlock: 24,
    groups: [{ blocks: 2, dataPerBlock: 43 }],
    alignments: [6, 30],
  },
  {
    version: 6,
    dataCodewords: 108,
    eccPerBlock: 16,
    groups: [{ blocks: 4, dataPerBlock: 27 }],
    alignments: [6, 34],
  },
  {
    version: 7,
    dataCodewords: 124,
    eccPerBlock: 18,
    groups: [{ blocks: 4, dataPerBlock: 31 }],
    alignments: [6, 22, 38],
    versionBits: 0x07c94,
  },
  {
    version: 8,
    dataCodewords: 154,
    eccPerBlock: 22,
    groups: [
      { blocks: 2, dataPerBlock: 38 },
      { blocks: 2, dataPerBlock: 39 },
    ],
    alignments: [6, 24, 42],
    versionBits: 0x085bc,
  },
];

// Tablas GF(256) con polinomio primitivo x^8 + x^4 + x^3 + x^2 + 1 (0x11d).
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]!;
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function reedSolomonGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j++) {
      next[j] = (next[j] ?? 0) ^ poly[j]!;
      next[j + 1] = (next[j + 1] ?? 0) ^ gfMul(poly[j]!, factor);
    }
    poly = next;
  }
  return poly;
}

function reedSolomonEcc(data: Uint8Array, eccLen: number): Uint8Array {
  const gen = reedSolomonGenerator(eccLen);
  const rem = new Uint8Array(eccLen);
  for (const byte of data) {
    const factor = byte ^ rem[0]!;
    rem.copyWithin(0, 1);
    rem[eccLen - 1] = 0;
    if (factor !== 0) {
      for (let i = 0; i < eccLen; i++) {
        rem[i] = rem[i]! ^ gfMul(gen[i + 1]!, factor);
      }
    }
  }
  return rem;
}

function encodeBits(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const bits: number[] = [];
  const push = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  // Modo Byte (0100) + longitud en 8 bits (versiones 1..9).
  push(0b0100, 4);
  push(bytes.length, 8);
  for (const b of bytes) push(b, 8);

  const totalBits = spec.dataCodewords * 8;
  const terminator = Math.min(4, totalBits - bits.length);
  push(0, terminator);
  while (bits.length % 8 !== 0) bits.push(0);

  const out = new Uint8Array(spec.dataCodewords);
  for (let i = 0; i < bits.length / 8; i++) {
    let byte = 0;
    for (let b = 0; b < 8; b++) byte = (byte << 1) | bits[i * 8 + b]!;
    out[i] = byte;
  }
  const padBytes = [0xec, 0x11];
  for (let i = bits.length / 8, p = 0; i < spec.dataCodewords; i++, p++) {
    out[i] = padBytes[p & 1]!;
  }
  return out;
}

function interleave(data: Uint8Array, spec: VersionSpec): Uint8Array {
  const dataBlocks: Uint8Array[] = [];
  const eccBlocks: Uint8Array[] = [];
  let offset = 0;
  for (const g of spec.groups) {
    for (let b = 0; b < g.blocks; b++) {
      const slice = data.slice(offset, offset + g.dataPerBlock);
      offset += g.dataPerBlock;
      dataBlocks.push(slice);
      eccBlocks.push(reedSolomonEcc(slice, spec.eccPerBlock));
    }
  }
  const maxData = Math.max(...dataBlocks.map((b) => b.length));
  const result: number[] = [];
  for (let i = 0; i < maxData; i++) {
    for (const block of dataBlocks) {
      if (i < block.length) result.push(block[i]!);
    }
  }
  for (let i = 0; i < spec.eccPerBlock; i++) {
    for (const ecc of eccBlocks) result.push(ecc[i]!);
  }
  return new Uint8Array(result);
}

function formatBits(mask: number): number {
  // Nivel M = 00 (2 bits) + máscara (3 bits) -> BCH(15,5) ^ 0x5412.
  const data = (0b00 << 3) | (mask & 0b111);
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function maskPredicate(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function buildBase(spec: VersionSpec) {
  const size = spec.version * 4 + 17;
  const modules: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const isFunc: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  const setFunc = (r: number, c: number, val: boolean) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    modules[r]![c] = val;
    isFunc[r]![c] = true;
  };

  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const dark =
          dr >= 0 &&
          dr <= 6 &&
          dc >= 0 &&
          dc <= 6 &&
          (dr === 0 ||
            dr === 6 ||
            dc === 0 ||
            dc === 6 ||
            (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFunc(top + dr, left + dc, dark);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const centers = spec.alignments;
  for (const r of centers) {
    for (const c of centers) {
      if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6))
        continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(r + dr, c + dc, dist !== 1);
        }
      }
    }
  }

  // Reserve format info & dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFunc(8, size - 1 - i, false);
    setFunc(size - 1 - i, 8, false);
  }
  setFunc(size - 8, 8, true);

  // Version info (V7+)
  if (spec.versionBits !== undefined) {
    for (let i = 0; i < 18; i++) {
      const bit = ((spec.versionBits >>> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  return { size, modules, isFunc };
}

function writeFormat(modules: boolean[][], mask: number) {
  const size = modules.length;
  const bits = formatBits(mask);
  const bit = (i: number) => ((bits >>> i) & 1) === 1;

  for (let i = 0; i <= 5; i++) modules[8]![i] = bit(14 - i);
  modules[8]![7] = bit(8);
  modules[8]![8] = bit(7);
  modules[7]![8] = bit(6);
  for (let i = 9; i < 15; i++) modules[14 - i]![8] = bit(14 - i);

  for (let i = 0; i < 8; i++) modules[8]![size - 1 - i] = bit(i);
  for (let i = 0; i < 7; i++) modules[size - 7 + i]![8] = bit(14 - i);
}

function penalty(modules: boolean[][]): number {
  const n = modules.length;
  let score = 0;
  // Regla 1: corridas horizontales y verticales >= 5
  for (let r = 0; r < n; r++) {
    let runH = 1;
    let runV = 1;
    for (let c = 1; c < n; c++) {
      if (modules[r]![c] === modules[r]![c - 1]) runH++;
      else {
        if (runH >= 5) score += 3 + (runH - 5);
        runH = 1;
      }
      if (modules[c]![r] === modules[c - 1]![r]) runV++;
      else {
        if (runV >= 5) score += 3 + (runV - 5);
        runV = 1;
      }
    }
    if (runH >= 5) score += 3 + (runH - 5);
    if (runV >= 5) score += 3 + (runV - 5);
  }
  // Regla 2: bloques 2x2 iguales
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = modules[r]![c];
      if (v === modules[r]![c + 1] && v === modules[r + 1]![c] && v === modules[r + 1]![c + 1]) {
        score += 3;
      }
    }
  }
  // Regla 4: balance de módulos oscuros
  let dark = 0;
  for (const row of modules) for (const cell of row) if (cell) dark++;
  const pct = (dark * 100) / (n * n);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

export function encodeQr(text: string): QrMatrix {
  const bytes = new TextEncoder().encode(text);
  const spec = SPECS.find((s) => bytes.length <= s.dataCodewords - 2);
  if (!spec) {
    throw new RangeError(
      `El contenido del QR supera la capacidad máxima soportada (${bytes.length} bytes).`,
    );
  }

  const codewords = interleave(encodeBits(bytes, spec), spec);
  const { size, modules: base, isFunc } = buildBase(spec);

  // Colocación zig-zag de bits de datos
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let columna = size - 1; columna > 0; columna -= 2) {
    // La columna 6 es el patrón de sincronización: desde ahí todo se corre un módulo a la izquierda.
    const right = columna <= 6 ? columna - 1 : columna;
    const upward = ((right + 1) & 2) === 0;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (isFunc[r]![c]) continue;
        const val =
          bitIdx < totalBits
            ? ((codewords[bitIdx >>> 3]! >>> (7 - (bitIdx & 7))) & 1) === 1
            : false;
        base[r]![c] = val;
        bitIdx++;
      }
    }
  }

  let bestMask = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  let bestModules = base;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = base.map((row, r) =>
      row.map((val, c) => (isFunc[r]![c] ? val : maskPredicate(mask, r, c) ? !val : val)),
    );
    writeFormat(candidate, mask);
    const sc = penalty(candidate);
    if (sc < bestScore) {
      bestScore = sc;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  writeFormat(bestModules, bestMask);
  return { version: spec.version, size, modules: bestModules };
}

/** Construye un único trazado SVG (`d`) para renderizar el QR con bordes nítidos a cualquier DPI. */
export function qrSvgPath(matrix: QrMatrix): string {
  const parts: string[] = [];
  for (let r = 0; r < matrix.size; r++) {
    const row = matrix.modules[r]!;
    for (let c = 0; c < matrix.size; c++) {
      if (row[c]) parts.push(`M${c},${r}h1v1h-1z`);
    }
  }
  return parts.join('');
}
