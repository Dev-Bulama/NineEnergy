import crypto from 'node:crypto';

/**
 * A software passkey for tests: makes the same signed responses a phone or laptop would
 * (ES256, "none" attestation, user verified), so the real WebAuthn checks run end to end.
 */
const b64url = (b) => Buffer.from(b).toString('base64url');

function head(major, n) {
  if (n < 24) return Buffer.from([(major << 5) | n]);
  if (n < 256) return Buffer.from([(major << 5) | 24, n]);
  return Buffer.from([(major << 5) | 25, n >> 8, n & 0xff]);
}
function cbor(v) {
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === 'string') {
    const b = Buffer.from(v);
    return Buffer.concat([head(3, b.length), b]);
  }
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  const entries = v instanceof Map ? [...v] : Object.entries(v);
  return Buffer.concat([
    head(5, entries.length),
    ...entries.flatMap(([k, x]) => [cbor(k), cbor(x)]),
  ]);
}

export function softAuthenticator({ rpID, origin }) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const credId = crypto.randomBytes(32);
  const rpIdHash = crypto.createHash('sha256').update(rpID).digest();
  let counter = 0;
  const clientData = (type, challenge, o = origin) =>
    Buffer.from(JSON.stringify({ type, challenge, origin: o, crossOrigin: false }));
  const flagsAndCount = (flags) => {
    counter += 1;
    const c = Buffer.alloc(4);
    c.writeUInt32BE(counter);
    return Buffer.concat([rpIdHash, Buffer.from([flags]), c]);
  };

  return {
    id: b64url(credId),
    /** Response to navigator.credentials.create() for these options. */
    create(options, { origin: o } = {}) {
      const cose = cbor(
        new Map([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, Buffer.from(jwk.x, 'base64url')],
          [-3, Buffer.from(jwk.y, 'base64url')],
        ]),
      );
      const len = Buffer.from([credId.length >> 8, credId.length & 0xff]);
      // flags: user present (0x01) + user verified (0x04) + attested data (0x40)
      const authData = Buffer.concat([flagsAndCount(0x45), Buffer.alloc(16), len, credId, cose]);
      const attestationObject = cbor({ fmt: 'none', attStmt: {}, authData });
      return {
        id: b64url(credId),
        rawId: b64url(credId),
        type: 'public-key',
        clientExtensionResults: {},
        authenticatorAttachment: 'platform',
        response: {
          clientDataJSON: b64url(clientData('webauthn.create', options.challenge, o)),
          attestationObject: b64url(attestationObject),
          transports: ['internal'],
        },
      };
    },
    /** Response to navigator.credentials.get() for these options. */
    get(options, { userVerified = true, origin: o } = {}) {
      const authData = flagsAndCount(userVerified ? 0x05 : 0x01);
      const cd = clientData('webauthn.get', options.challenge, o);
      const signature = crypto.sign(
        'sha256',
        Buffer.concat([authData, crypto.createHash('sha256').update(cd).digest()]),
        privateKey,
      );
      return {
        id: b64url(credId),
        rawId: b64url(credId),
        type: 'public-key',
        clientExtensionResults: {},
        authenticatorAttachment: 'platform',
        response: {
          clientDataJSON: b64url(cd),
          authenticatorData: b64url(authData),
          signature: b64url(signature),
          userHandle: b64url(Buffer.from('user')),
        },
      };
    },
  };
}
