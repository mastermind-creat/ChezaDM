import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  consumeE2eeUnlockTicket,
  consumeMobileCallSession,
  createE2eeUnlockTicket,
  createMobileCallSession,
} from '../server/securityAuth.ts';

function canonicalFingerprint(jwk: JsonWebKey): string {
  const canonical = JSON.stringify({
    crv: jwk.crv,
    kty: jwk.kty,
    x: jwk.x,
    y: jwk.y,
  });
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('base64url');
}

test('createE2eeUnlockTicket enforces userId binding and single-use consumption', () => {
  const ticket = createE2eeUnlockTicket({
    userId: 'user-alice',
    syncMode: 'current_device',
  });
  assert.ok(ticket.length >= 32);

  // Wrong user cannot consume or burn Alice's ticket
  assert.equal(consumeE2eeUnlockTicket(ticket, 'user-mallory'), null);

  // Correct user consumes it once
  const claimed = consumeE2eeUnlockTicket(ticket, 'user-alice');
  assert.ok(claimed);
  assert.equal(claimed.userId, 'user-alice');
  assert.equal(claimed.syncMode, 'current_device');

  // Replay fails
  assert.equal(consumeE2eeUnlockTicket(ticket, 'user-alice'), null);
});

test('createMobileCallSession issues single-use ticket containing LiveKit metadata', () => {
  const ticket = createMobileCallSession({
    userId: 'user-alice',
    roomId: 'DM-TEST1',
    roomName: 'Bob',
    callId: 'call-123',
    kind: 'video',
    livekitUrl: 'wss://livekit.example.com',
    livekitToken: 'lk-jwt-token-placeholder',
    displayName: '@alice',
    peerName: 'Bob',
    peerAvatar: 'https://example.com/bob.png',
  });
  assert.ok(ticket.length >= 32);

  const session = consumeMobileCallSession(ticket);
  assert.ok(session);
  assert.equal(session.roomId, 'DM-TEST1');
  assert.equal(session.kind, 'video');
  assert.equal(session.livekitUrl, 'wss://livekit.example.com');
  assert.equal(session.livekitToken, 'lk-jwt-token-placeholder');
  assert.equal(session.peerName, 'Bob');

  // Single-use: second claim must fail
  assert.equal(consumeMobileCallSession(ticket), null);
});

test('E2EE ECDH P-256 + HKDF-SHA256 + AES-256-GCM matches web/mobile envelope format', () => {
  const roomId = 'DM-ROOM42';
  const plaintext = 'Habari! Tukutane saa kumi kamili.';

  const alice = crypto.createECDH('prime256v1');
  alice.generateKeys();
  const alicePair = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const bobPair = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });

  const alicePubJwk = alicePair.publicKey.export({ format: 'jwk' });
  const bobPubJwk = bobPair.publicKey.export({ format: 'jwk' });
  const aliceFp = canonicalFingerprint(alicePubJwk);
  const bobFp = canonicalFingerprint(bobPubJwk);

  // Encrypt as Alice (mirroring web utils/e2ee.ts)
  const aliceSecret = crypto.diffieHellman({
    privateKey: alicePair.privateKey,
    publicKey: bobPair.publicKey,
  });
  const sortedPair = aliceFp <= bobFp ? `${aliceFp}:${bobFp}` : `${bobFp}:${aliceFp}`;
  const salt = Buffer.from(`ChezaDM-Salt-v1|${roomId}`, 'utf8');
  const info = Buffer.from(`ChezaDM-E2EE-v1|${roomId}|${sortedPair}`, 'utf8');
  const aesKeyAlice = Buffer.from(crypto.hkdfSync('sha256', aliceSecret, salt, info, 32));

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', aesKeyAlice, iv);
  cipher.setAAD(Buffer.from(roomId, 'utf8'));
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const envelope = `e2ee:v1:${JSON.stringify({
    v: 1,
    iv: iv.toString('base64'),
    ct: Buffer.concat([enc, tag]).toString('base64'),
    sp: aliceFp,
    rp: bobFp,
    pk: JSON.stringify(alicePubJwk),
    rpk: JSON.stringify(bobPubJwk),
  })}`;

  // Decrypt as Bob (mirroring mobile/services/e2ee.ts)
  const parsed = JSON.parse(envelope.slice('e2ee:v1:'.length)) as {
    v: number;
    iv: string;
    ct: string;
    sp: string;
    rp: string;
    pk: string;
    rpk: string;
  };
  assert.equal(parsed.v, 1);

  const bobSecret = crypto.diffieHellman({
    privateKey: bobPair.privateKey,
    publicKey: alicePair.publicKey,
  });
  const bobSortedPair = bobFp <= aliceFp ? `${bobFp}:${aliceFp}` : `${aliceFp}:${bobFp}`;
  const bobInfo = Buffer.from(`ChezaDM-E2EE-v1|${roomId}|${bobSortedPair}`, 'utf8');
  const aesKeyBob = Buffer.from(crypto.hkdfSync('sha256', bobSecret, salt, bobInfo, 32));
  assert.deepEqual(aesKeyBob, aesKeyAlice);

  const ctWithTag = Buffer.from(parsed.ct, 'base64');
  const body = ctWithTag.subarray(0, ctWithTag.length - 16);
  const authTag = ctWithTag.subarray(ctWithTag.length - 16);
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    aesKeyBob,
    Buffer.from(parsed.iv, 'base64')
  );
  decipher.setAAD(Buffer.from(roomId, 'utf8'));
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
  assert.equal(decrypted, plaintext);
});
