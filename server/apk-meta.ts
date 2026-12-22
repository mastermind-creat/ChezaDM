import zlib from 'node:zlib';

export interface ApkManifestMeta {
  versionName: string | null;
  versionCode: number | null;
  packageName: string | null;
}

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LFH_SIG = 0x04034b50;
const RES_XML_TYPE = 0x0003;
const RES_STRING_POOL_TYPE = 0x0001;
const RES_XML_START_ELEMENT_TYPE = 0x0102;
const TYPE_STRING = 0x03;
const TYPE_INT_DEC = 0x10;
const TYPE_INT_HEX = 0x11;
const UTF8_FLAG = 1 << 8;

function extractZipEntry(zip: Buffer, targetName: string): Buffer | null {
  // Locate End of Central Directory (search backwards up to 64 KB + 22 bytes)
  const minPos = Math.max(0, zip.length - 65557);
  let eocdOffset = -1;
  for (let i = zip.length - 22; i >= minPos; i -= 1) {
    if (zip.readUInt32LE(i) === EOCD_SIG) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return null;

  const totalEntries = zip.readUInt16LE(eocdOffset + 10);
  const cdOffset = zip.readUInt32LE(eocdOffset + 16);
  let pos = cdOffset;

  for (let i = 0; i < totalEntries && pos + 46 <= zip.length; i += 1) {
    if (zip.readUInt32LE(pos) !== CD_SIG) break;
    const method = zip.readUInt16LE(pos + 10);
    const compressedSize = zip.readUInt32LE(pos + 20);
    const nameLen = zip.readUInt16LE(pos + 28);
    const extraLen = zip.readUInt16LE(pos + 30);
    const commentLen = zip.readUInt16LE(pos + 32);
    const localHeaderOffset = zip.readUInt32LE(pos + 42);

    const nameEnd = pos + 46 + nameLen;
    if (nameEnd > zip.length) break;
    const entryName = zip.toString('utf8', pos + 46, nameEnd);
    pos = nameEnd + extraLen + commentLen;

    if (entryName !== targetName) continue;
    if (localHeaderOffset + 30 > zip.length) return null;
    if (zip.readUInt32LE(localHeaderOffset) !== LFH_SIG) return null;

    const lfhNameLen = zip.readUInt16LE(localHeaderOffset + 26);
    const lfhExtraLen = zip.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zip.length) return null;

    const raw = zip.subarray(dataStart, dataEnd);
    if (method === 0) return Buffer.from(raw);
    if (method === 8) {
      return zlib.inflateRawSync(raw, { maxOutputLength: 16 * 1024 * 1024 });
    }
    return null;
  }
  return null;
}

function readUtf8Length(buf: Buffer, offset: number): { length: number; next: number } {
  const first = buf.readUInt8(offset);
  if ((first & 0x80) === 0) {
    return { length: first, next: offset + 1 };
  }
  const second = buf.readUInt8(offset + 1);
  return { length: ((first & 0x7f) << 8) | second, next: offset + 2 };
}

function parseStringPool(buf: Buffer, start: number, chunkSize: number): string[] {
  const stringCount = buf.readUInt32LE(start + 8);
  const flags = buf.readUInt32LE(start + 16);
  const stringsStart = buf.readUInt32LE(start + 20);
  const isUtf8 = (flags & UTF8_FLAG) !== 0;

  const offsetsBase = start + 28;
  const poolBase = start + stringsStart;
  const endLimit = start + chunkSize;
  const out: string[] = [];

  for (let i = 0; i < stringCount; i += 1) {
    const offPos = offsetsBase + i * 4;
    if (offPos + 4 > endLimit) break;
    const strOffset = poolBase + buf.readUInt32LE(offPos);
    if (strOffset >= endLimit) {
      out.push('');
      continue;
    }
    try {
      if (isUtf8) {
        const charInfo = readUtf8Length(buf, strOffset);
        const byteInfo = readUtf8Length(buf, charInfo.next);
        const sEnd = Math.min(endLimit, byteInfo.next + byteInfo.length);
        out.push(buf.toString('utf8', byteInfo.next, sEnd));
      } else {
        let charLen = buf.readUInt16LE(strOffset);
        let p = strOffset + 2;
        if ((charLen & 0x8000) !== 0) {
          const low = buf.readUInt16LE(p);
          charLen = ((charLen & 0x7fff) << 16) | low;
          p += 2;
        }
        const byteLen = charLen * 2;
        const sEnd = Math.min(endLimit, p + byteLen);
        out.push(buf.toString('utf16le', p, sEnd));
      }
    } catch {
      out.push('');
    }
  }
  return out;
}

/**
 * Extracts versionName, versionCode, and packageName directly from the binary
 * AndroidManifest.xml inside an Android APK buffer (zero external tools required).
 */
export function parseApkManifestMeta(apkBuffer: Buffer): ApkManifestMeta {
  const empty: ApkManifestMeta = { versionName: null, versionCode: null, packageName: null };
  try {
    if (!Buffer.isBuffer(apkBuffer) || apkBuffer.length < 64) return empty;
    const manifest = extractZipEntry(apkBuffer, 'AndroidManifest.xml');
    if (!manifest || manifest.length < 16) return empty;

    const rootType = manifest.readUInt16LE(0);
    if (rootType !== RES_XML_TYPE) return empty;
    const rootHeaderSize = manifest.readUInt16LE(2);
    const totalSize = Math.min(manifest.length, manifest.readUInt32LE(4));

    let pos = rootHeaderSize;
    let strings: string[] = [];

    while (pos + 8 <= totalSize) {
      const type = manifest.readUInt16LE(pos);
      const headerSize = manifest.readUInt16LE(pos + 2);
      const chunkSize = manifest.readUInt32LE(pos + 4);
      if (chunkSize < 8 || pos + chunkSize > manifest.length) break;

      if (type === RES_STRING_POOL_TYPE) {
        strings = parseStringPool(manifest, pos, chunkSize);
      } else if (type === RES_XML_START_ELEMENT_TYPE) {
        // ResXMLTree_node (16 bytes) + ResXMLTree_attrExt (20 bytes)
        if (pos + 36 > manifest.length) break;
        const nameIdx = manifest.readInt32LE(pos + 20);
        const elementName = nameIdx >= 0 && nameIdx < strings.length ? strings[nameIdx] : '';

        if (elementName === 'manifest') {
          const attrStart = manifest.readUInt16LE(pos + 24);
          const attrSize = manifest.readUInt16LE(pos + 26);
          const attrCount = manifest.readUInt16LE(pos + 28);
          let attrPos = pos + headerSize + attrStart;

          let versionName: string | null = null;
          let versionCode: number | null = null;
          let packageName: string | null = null;

          for (let a = 0; a < attrCount && attrPos + 20 <= pos + chunkSize; a += 1) {
            const attrNameIdx = manifest.readInt32LE(attrPos + 4);
            const rawValueIdx = manifest.readInt32LE(attrPos + 8);
            const valueType = manifest.readUInt8(attrPos + 15);
            const valueData = manifest.readUInt32LE(attrPos + 16);
            const attrName =
              attrNameIdx >= 0 && attrNameIdx < strings.length ? strings[attrNameIdx] : '';

            if (attrName === 'versionName') {
              if (rawValueIdx >= 0 && rawValueIdx < strings.length && strings[rawValueIdx]) {
                versionName = strings[rawValueIdx].trim().replace(/^v/i, '');
              } else if (valueType === TYPE_STRING && valueData < strings.length) {
                versionName = strings[valueData].trim().replace(/^v/i, '');
              }
            } else if (attrName === 'versionCode') {
              if (valueType === TYPE_INT_DEC || valueType === TYPE_INT_HEX) {
                const code = valueData >>> 0;
                if (code > 0 && code < 2_100_000_000) versionCode = code;
              } else if (rawValueIdx >= 0 && rawValueIdx < strings.length) {
                const parsed = Number.parseInt(strings[rawValueIdx], 10);
                if (Number.isInteger(parsed) && parsed > 0) versionCode = parsed;
              }
            } else if (attrName === 'package') {
              if (rawValueIdx >= 0 && rawValueIdx < strings.length) {
                packageName = strings[rawValueIdx].trim();
              } else if (valueType === TYPE_STRING && valueData < strings.length) {
                packageName = strings[valueData].trim();
              }
            }

            attrPos += attrSize || 20;
          }

          return { versionName, versionCode, packageName };
        }
      }

      pos += chunkSize;
    }

    return empty;
  } catch {
    return empty;
  }
}
