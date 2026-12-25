export interface QrMatrix {
  version: number;
  size: number;
  /** 1 表示深色模块，0 表示浅色模块 */
  grid: Uint8Array[];
}

interface QrVersionSpec {
  version: number;
  size: number;
  dataCodewords: number;
  ecCodewords: number;
  alignCenter: number | null;
}

// ISO/IEC 18004 ECC-L 单块规格（Version 1..4，支持最多 78 字节 UTF-8 文本，覆盖常见站点 URL）
const QR_SPECS: readonly QrVersionSpec[] = [
  { version: 1, size: 21, dataCodewords: 19, ecCodewords: 7, alignCenter: null },
  { version: 2, size: 25, dataCodewords: 34, ecCodewords: 10, alignCenter: 18 },
  { version: 3, size: 29, dataCodewords: 55, ecCodewords: 15, alignCenter: 22 },
  { version: 4, size: 33, dataCodewords: 80, ecCodewords: 20, alignCenter: 26 },
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let value = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = value;
    GF_LOG[value] = i;
    value <<= 1;
    if (value & 0x100) {
      value ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function buildRsGenerator(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function computeRsRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = buildRsGenerator(ecCount);
  const buffer = new Uint8Array(data.length + ecCount);
  buffer.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = buffer[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        buffer[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return buffer.slice(data.length);
}

/**
 * 计算 ECC-L (01) + 指定掩码号的 15 位格式信息（BCH(15,5) ^ 0x5412）
 */
function encodeFormatBits(maskId: number): number {
  const data = (0b01 << 3) | (maskId & 0b111);
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if (rem & (1 << i)) {
      rem ^= 0x537 << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

/**
 * 纯前端零依赖 QR Code 矩阵编码器（Byte 模式，ECC-L，Version 1~4）。
 * 用于离线在 Canvas 上绘制可扫码的站点二维码，无外网请求与跨域污染风险。
 */
export function encodeQrMatrix(text: string): QrMatrix {
  const normalized = text.trim() || 'https://app.ebbinghaus-vocab.workers.dev';
  const rawBytes = new TextEncoder().encode(normalized);
  const spec =
    QR_SPECS.find((item) => rawBytes.length <= item.dataCodewords - 2) ??
    QR_SPECS[QR_SPECS.length - 1];
  const payload = rawBytes.slice(0, spec.dataCodewords - 2);

  // 字节模式（0100）+ 8 位长度 + 数据 + 结束符 + 字节对齐
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >> i) & 1);
    }
  };
  pushBits(0b0100, 4);
  pushBits(payload.length, 8);
  for (const byte of payload) {
    pushBits(byte, 8);
  }
  const capacityBits = spec.dataCodewords * 8;
  pushBits(0, Math.min(4, capacityBits - bits.length));
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const dataCW = new Uint8Array(spec.dataCodewords);
  let cwIndex = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) {
      byte = (byte << 1) | bits[i + j];
    }
    dataCW[cwIndex++] = byte;
  }
  const padCodewords = [0xec, 0x11];
  let padTurn = 0;
  while (cwIndex < spec.dataCodewords) {
    dataCW[cwIndex++] = padCodewords[padTurn++ & 1];
  }

  const ecCW = computeRsRemainder(dataCW, spec.ecCodewords);
  const allCW = new Uint8Array(dataCW.length + ecCW.length);
  allCW.set(dataCW);
  allCW.set(ecCW, dataCW.length);

  const { size } = spec;
  const grid = Array.from({ length: size }, () => new Uint8Array(size));
  const reserved = Array.from({ length: size }, () => new Uint8Array(size));

  const setModule = (r: number, c: number, dark: boolean, lock = true) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    grid[r][c] = dark ? 1 : 0;
    if (lock) reserved[r][c] = 1;
  };

  // 三个定位符及外围白色分隔区
  const placeFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inFinder = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark =
          inFinder &&
          (dr === 0 ||
            dr === 6 ||
            dc === 0 ||
            dc === 6 ||
            (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setModule(r, c, dark, true);
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // 对齐图形（V2~V4 右下角单个 5×5 对齐块）
  if (spec.alignCenter !== null) {
    const center = spec.alignCenter;
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
        setModule(center + dr, center + dc, dark, true);
      }
    }
  }

  // 时序图形
  for (let i = 8; i < size - 8; i++) {
    setModule(6, i, i % 2 === 0, true);
    setModule(i, 6, i % 2 === 0, true);
  }

  // 预留格式信息区 + 固定暗模块
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      reserved[8][i] = 1;
      reserved[i][8] = 1;
    }
  }
  for (let i = size - 8; i < size; i++) {
    reserved[8][i] = 1;
    reserved[i][8] = 1;
  }
  setModule(size - 8, 8, true, true);

  // 数据位按之字形填充
  const dataBits: number[] = [];
  for (const cw of allCW) {
    for (let b = 7; b >= 0; b--) {
      dataBits.push((cw >> b) & 1);
    }
  }
  let bitIdx = 0;
  let upward = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const row = upward ? size - 1 - step : step;
      for (const offset of [0, -1]) {
        const c = col + offset;
        if (!reserved[row][c]) {
          grid[row][c] = bitIdx < dataBits.length ? dataBits[bitIdx++] : 0;
        }
      }
    }
    upward = !upward;
  }

  // 应用掩码 0: (r + c) % 2 === 0
  const maskId = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!reserved[r][c] && (r + c) % 2 === 0) {
        grid[r][c] ^= 1;
      }
    }
  }

  // 写入两份格式信息
  const fmt = encodeFormatBits(maskId);
  const fmtBit = (index: number) => (fmt >> index) & 1;
  const topLeftCoords: readonly [number, number][] = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  for (let i = 0; i < 15; i++) {
    const [r, c] = topLeftCoords[i];
    grid[r][c] = fmtBit(14 - i);
  }
  for (let i = 0; i < 7; i++) {
    grid[size - 1 - i][8] = fmtBit(14 - i);
  }
  for (let i = 0; i < 8; i++) {
    grid[8][size - 8 + i] = fmtBit(7 - i);
  }

  return { version: spec.version, size, grid };
}
