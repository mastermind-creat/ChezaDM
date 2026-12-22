import assert from 'node:assert/strict';
import test from 'node:test';
import zlib from 'node:zlib';
import { parseApkManifestMeta } from '../server/apk-meta.ts';

function buildMinimalZip(entries: Array<{ name: string; data: Buffer; compress?: boolean }>): Buffer {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const method = entry.compress ? 8 : 0;
    const compData = entry.compress ? zlib.deflateRawSync(entry.data) : entry.data;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt32LE(0, 14);
    lfh.writeUInt32LE(compData.length, 18);
    lfh.writeUInt32LE(entry.data.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);
    localParts.push(lfh, nameBuf, compData);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt32LE(0, 16);
    cdh.writeUInt32LE(compData.length, 20);
    cdh.writeUInt32LE(entry.data.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt32LE(offset, 42);
    cdParts.push(cdh, nameBuf);

    offset += lfh.length + nameBuf.length + compData.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function buildBinaryManifest(
  opts: { versionName: string; versionCode: number; packageName: string; utf8?: boolean }
): Buffer {
  const strings = ['manifest', 'versionName', 'versionCode', 'package', opts.versionName, opts.packageName];
  const encodedStrings: Buffer[] = [];
  const offsets: number[] = [];
  let cursor = 0;

  for (const s of strings) {
    offsets.push(cursor);
    if (opts.utf8) {
      const b = Buffer.from(s, 'utf8');
      const chunk = Buffer.concat([Buffer.from([s.length, b.length]), b, Buffer.from([0])]);
      encodedStrings.push(chunk);
      cursor += chunk.length;
    } else {
      const b = Buffer.from(s, 'utf16le');
      const lenBuf = Buffer.alloc(2);
      lenBuf.writeUInt16LE(s.length, 0);
      const chunk = Buffer.concat([lenBuf, b, Buffer.from([0, 0])]);
      encodedStrings.push(chunk);
      cursor += chunk.length;
    }
  }

  const poolHeaderSize = 28;
  const offsetsSize = strings.length * 4;
  const rawPool = Buffer.concat(encodedStrings);
  const padLen = (4 - (rawPool.length % 4)) % 4;
  const poolChunkSize = poolHeaderSize + offsetsSize + rawPool.length + padLen;
  const poolBuf = Buffer.alloc(poolChunkSize);
  poolBuf.writeUInt16LE(0x0001, 0);
  poolBuf.writeUInt16LE(poolHeaderSize, 2);
  poolBuf.writeUInt32LE(poolChunkSize, 4);
  poolBuf.writeUInt32LE(strings.length, 8);
  poolBuf.writeUInt32LE(0, 12);
  poolBuf.writeUInt32LE(opts.utf8 ? 1 << 8 : 0, 16);
  poolBuf.writeUInt32LE(poolHeaderSize + offsetsSize, 20);
  poolBuf.writeUInt32LE(0, 24);
  offsets.forEach((off, idx) => poolBuf.writeUInt32LE(off, 28 + idx * 4));
  rawPool.copy(poolBuf, poolHeaderSize + offsetsSize);

  const attrCount = 3;
  const elSize = 16 + 20 + attrCount * 20;
  const elBuf = Buffer.alloc(elSize);
  elBuf.writeUInt16LE(0x0102, 0); // START_ELEMENT
  elBuf.writeUInt16LE(16, 2); // headerSize
  elBuf.writeUInt32LE(elSize, 4);
  elBuf.writeInt32LE(-1, 16); // ns
  elBuf.writeInt32LE(0, 20); // name = "manifest"
  elBuf.writeUInt16LE(20, 24); // attrStart
  elBuf.writeUInt16LE(20, 26); // attrSize
  elBuf.writeUInt16LE(attrCount, 28);

  // versionName (string idx 4)
  let ap = 36;
  elBuf.writeInt32LE(-1, ap);
  elBuf.writeInt32LE(1, ap + 4);
  elBuf.writeInt32LE(4, ap + 8);
  elBuf.writeUInt8(0x03, ap + 15);
  elBuf.writeUInt32LE(4, ap + 16);

  // versionCode (int dec)
  ap += 20;
  elBuf.writeInt32LE(-1, ap);
  elBuf.writeInt32LE(2, ap + 4);
  elBuf.writeInt32LE(-1, ap + 8);
  elBuf.writeUInt8(0x10, ap + 15);
  elBuf.writeUInt32LE(opts.versionCode, ap + 16);

  // package (string idx 5)
  ap += 20;
  elBuf.writeInt32LE(-1, ap);
  elBuf.writeInt32LE(3, ap + 4);
  elBuf.writeInt32LE(5, ap + 8);
  elBuf.writeUInt8(0x03, ap + 15);
  elBuf.writeUInt32LE(5, ap + 16);

  const rootHeader = Buffer.alloc(8);
  const totalSize = 8 + poolBuf.length + elBuf.length;
  rootHeader.writeUInt16LE(0x0003, 0);
  rootHeader.writeUInt16LE(8, 2);
  rootHeader.writeUInt32LE(totalSize, 4);
  return Buffer.concat([rootHeader, poolBuf, elBuf]);
}

test('parses deflated UTF-16 binary AndroidManifest.xml', () => {
  const manifest = buildBinaryManifest({
    versionName: '2.5.5',
    versionCode: 7,
    packageName: 'com.mastermind.chezadm',
    utf8: false,
  });
  const apk = buildMinimalZip([{ name: 'AndroidManifest.xml', data: manifest, compress: true }]);
  assert.deepEqual(parseApkManifestMeta(apk), {
    versionName: '2.5.5',
    versionCode: 7,
    packageName: 'com.mastermind.chezadm',
  });
});

test('parses stored UTF-8 binary AndroidManifest.xml', () => {
  const manifest = buildBinaryManifest({
    versionName: 'v2.5.4',
    versionCode: 6,
    packageName: 'com.mastermind.chezadm',
    utf8: true,
  });
  const apk = buildMinimalZip([{ name: 'AndroidManifest.xml', data: manifest, compress: false }]);
  assert.deepEqual(parseApkManifestMeta(apk), {
    versionName: '2.5.4',
    versionCode: 6,
    packageName: 'com.mastermind.chezadm',
  });
});

test('returns null metadata for invalid buffers', () => {
  assert.deepEqual(parseApkManifestMeta(Buffer.from('not an apk')), {
    versionName: null,
    versionCode: null,
    packageName: null,
  });
});
