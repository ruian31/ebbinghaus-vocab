import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

const LOCAL_FILE_HEADER_SIG = 0x04034b50;
const CENTRAL_DIR_HEADER_SIG = 0x02014b50;
const END_OF_CENTRAL_DIR_SIG = 0x06054b50;
const METHOD_STORE = 0;
const METHOD_DEFLATE = 8;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(buffer) {
  if (typeof zlib.crc32 === 'function') {
    return zlib.crc32(buffer) >>> 0;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * 校验 ZIP 内部条目路径是否安全（禁止绝对路径、盘符、空字节与 ../ 目录穿越）
 */
export function sanitizeZipEntryName(rawName) {
  if (typeof rawName !== 'string' || !rawName || rawName.includes('\0')) {
    return null;
  }
  const normalized = rawName.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) {
    return null;
  }
  const parts = normalized.split('/').filter((segment) => segment.length > 0);
  if (parts.length === 0) {
    return null;
  }
  for (const segment of parts) {
    if (segment === '.' || segment === '..') {
      return null;
    }
  }
  return parts.join('/');
}

/**
 * 将内存文件列表打包为标准 PKZIP（支持 Java ZipInputStream / macOS / Windows / unzip）
 * @param {Array<{ name: string; data: Buffer | Uint8Array }>} entries
 * @returns {Buffer}
 */
export function createZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const safeName = sanitizeZipEntryName(entry.name);
    if (!safeName) {
      throw new Error(`Unsafe zip entry name: ${String(entry?.name)}`);
    }

    const rawBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const nameBuf = Buffer.from(safeName, 'utf8');
    const crc = computeCrc32(rawBuf);
    const deflated = zlib.deflateRawSync(rawBuf, { level: 9 });
    const useDeflate = deflated.length < rawBuf.length;
    const method = useDeflate ? METHOD_DEFLATE : METHOD_STORE;
    const payload = useDeflate ? deflated : rawBuf;

    // Local File Header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(LOCAL_FILE_HEADER_SIG, 0);
    localHeader.writeUInt16LE(20, 4); // version needed: 2.0
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10); // mod time (deterministic)
    localHeader.writeUInt16LE(0x0021, 12); // mod date 1980-01-01 (deterministic)
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra len

    localParts.push(localHeader, nameBuf, payload);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(CENTRAL_DIR_HEADER_SIG, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x0021, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra len
    centralHeader.writeUInt16LE(0, 32); // comment len
    centralHeader.writeUInt16LE(0, 34); // disk start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(END_OF_CENTRAL_DIR_SIG, 0);
  eocd.writeUInt16LE(0, 4); // disk num
  eocd.writeUInt16LE(0, 6); // central dir disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment len

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

function findEocdOffset(zipBuf) {
  const minOffset = Math.max(0, zipBuf.length - 65557);
  for (let i = zipBuf.length - 22; i >= minOffset; i -= 1) {
    if (zipBuf.readUInt32LE(i) === END_OF_CENTRAL_DIR_SIG) {
      return i;
    }
  }
  return -1;
}

/**
 * 安全解压标准 ZIP Buffer 到目标目录（带 Zip Slip 路径防护、CRC32 校验与单包大小上限）
 */
export async function extractZipBufferSafe(
  zipBuf,
  targetDir,
  { maxFiles = 2000, maxTotalBytes = 64 * 1024 * 1024 } = {}
) {
  const buf = Buffer.isBuffer(zipBuf) ? zipBuf : Buffer.from(zipBuf);
  if (buf.length < 22) {
    throw new Error('ZIP 文件损坏或过短');
  }

  const eocdOffset = findEocdOffset(buf);
  if (eocdOffset < 0) {
    throw new Error('无效的 ZIP 文件（缺少 EOCD）');
  }

  const entryCount = buf.readUInt16LE(eocdOffset + 10);
  const centralSize = buf.readUInt32LE(eocdOffset + 12);
  const centralOffset = buf.readUInt32LE(eocdOffset + 16);

  if (entryCount > maxFiles) {
    throw new Error(`ZIP 文件数量超限（${entryCount} > ${maxFiles}）`);
  }
  if (centralOffset + centralSize > buf.length) {
    throw new Error('ZIP 中央目录越界');
  }

  const resolvedRoot = path.resolve(targetDir);
  await fs.mkdir(resolvedRoot, { recursive: true });

  let cursor = centralOffset;
  let totalWritten = 0;
  let extractedFiles = 0;

  for (let i = 0; i < entryCount; i += 1) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== CENTRAL_DIR_HEADER_SIG) {
      throw new Error('ZIP 中央目录条目损坏');
    }

    const method = buf.readUInt16LE(cursor + 10);
    const expectedCrc = buf.readUInt32LE(cursor + 16);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);

    const rawName = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    // 跳过目录条目
    if (rawName.endsWith('/')) {
      continue;
    }

    const safeRelPath = sanitizeZipEntryName(rawName);
    if (!safeRelPath) {
      throw new Error(`检测到不安全的 ZIP 路径：${rawName}`);
    }

    if (
      localHeaderOffset + 30 > buf.length ||
      buf.readUInt32LE(localHeaderOffset) !== LOCAL_FILE_HEADER_SIG
    ) {
      throw new Error(`ZIP 本地文件头损坏：${safeRelPath}`);
    }

    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buf.length) {
      throw new Error(`ZIP 条目数据越界：${safeRelPath}`);
    }

    const compressedSlice = buf.subarray(dataStart, dataEnd);
    let content;
    if (method === METHOD_STORE) {
      content = compressedSlice;
    } else if (method === METHOD_DEFLATE) {
      content = zlib.inflateRawSync(compressedSlice);
    } else {
      throw new Error(`不支持的 ZIP 压缩方式 (${method})：${safeRelPath}`);
    }

    if (content.length !== uncompressedSize) {
      throw new Error(`ZIP 解压长度不一致：${safeRelPath}`);
    }
    const actualCrc = computeCrc32(content);
    if (actualCrc !== expectedCrc) {
      throw new Error(`ZIP CRC32 校验失败：${safeRelPath}`);
    }

    totalWritten += content.length;
    if (totalWritten > maxTotalBytes) {
      throw new Error('ZIP 解压总体积超出安全上限');
    }

    const outPath = path.resolve(resolvedRoot, safeRelPath);
    if (outPath !== resolvedRoot && !outPath.startsWith(`${resolvedRoot}${path.sep}`)) {
      throw new Error(`ZIP 路径穿越被拦截：${rawName}`);
    }

    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, content);
    extractedFiles += 1;
  }

  return { extractedFiles, totalWritten };
}
