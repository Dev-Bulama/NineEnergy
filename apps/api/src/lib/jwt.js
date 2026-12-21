import { SignJWT, jwtVerify } from 'jose';
import { env } from '../config/env.js';

const ACCESS = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
const MFA = new TextEncoder().encode(`${env.JWT_REFRESH_SECRET}:mfa`);
const ISS = 'nine-api';

export const ACCESS_TTL_SECONDS = 15 * 60;

/** 15-minute access token. `sid` ties it to a session (refresh-token family). */
export function signAccessToken({ userId, sessionId, tokenVersion, staff }) {
  return new SignJWT({ sid: sessionId, tv: tokenVersion, stf: staff ? 1 : 0 })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(String(userId))
    .setIssuer(ISS)
    .setAudience('access')
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TTL_SECONDS}s`)
    .sign(ACCESS);
}

export async function verifyAccessToken(token) {
  const { payload } = await jwtVerify(token, ACCESS, {
    issuer: ISS,
    audience: 'access',
    algorithms: ['HS256'],
  });
  return payload;
}

/** 5-minute token proving the password step passed; exchanged at /auth/2fa/verify. */
export function signMfaToken({ userId, remember, platform, method }) {
  return new SignJWT({ rem: remember ? 1 : 0, plt: platform, mth: method })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(String(userId))
    .setIssuer(ISS)
    .setAudience('mfa')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(MFA);
}

export async function verifyMfaToken(token) {
  const { payload } = await jwtVerify(token, MFA, {
    issuer: ISS,
    audience: 'mfa',
    algorithms: ['HS256'],
  });
  return payload;
}
