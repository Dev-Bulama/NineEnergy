import { verifyAccessToken } from '../lib/jwt.js';
import { HttpError } from '../lib/errors.js';
import { COOKIES } from '../auth/transport.js';
import { isSessionActive } from '../auth/sessions.js';
import { getAccess } from '../auth/users.js';
import { getSetting, verificationPolicy, needsVerification } from '../services/settings.js';

/**
 * Resolve req.user from a Bearer token (mobile) or the access cookie (web). Never throws for
 * missing/invalid credentials; use requireAuth to enforce.
 */
export function authenticate({ db }) {
  return async (req, _res, next) => {
    const header = req.get('authorization');
    const token = header?.startsWith('Bearer ') ? header.slice(7) : req.cookies?.[COOKIES.access];
    if (!token) return next();
    let claims;
    try {
      claims = await verifyAccessToken(token);
    } catch {
      req.authError = 'TOKEN_INVALID';
      return next();
    }
    const user = await db('users')
      .where({ id: Number(claims.sub) })
      .first();
    if (!user || user.status !== 'active' || user.token_version !== claims.tv) {
      req.authError = 'TOKEN_REVOKED';
      return next();
    }
    if (!(await isSessionActive(db, user.id, claims.sid))) {
      req.authError = 'SESSION_REVOKED';
      return next();
    }
    req.user = user;
    req.sessionId = claims.sid;
    next();
  };
}

export function requireAuth(req, _res, next) {
  if (!req.user) {
    return next(
      new HttpError(401, req.authError || 'UNAUTHENTICATED', 'Please sign in to continue.'),
    );
  }
  next();
}

/** Email and/or phone must be verified, as Admin › Settings › Security requires. */
export function requireVerified({ db }) {
  return async (req, _res, next) => {
    if (!req.user) return requireAuth(req, _res, next);
    const policy = await verificationPolicy(db);
    if (needsVerification(req.user, policy)) {
      const what = [
        policy.email && !req.user.email_verified_at && 'email',
        policy.phone && !req.user.phone_verified_at && 'phone number',
      ]
        .filter(Boolean)
        .join(' and ');
      return next(new HttpError(403, 'VERIFICATION_REQUIRED', `Verify your ${what} first.`));
    }
    next();
  };
}

/**
 * Staff only (a role with is_staff). When auth.staffRequire2fa is on, staff without 2FA get
 * 403 MFA_ENROLLMENT_REQUIRED (the admin UI then shows the enrolment screen).
 */
export function requireStaff({ db }) {
  return async (req, res, next) => {
    if (!req.user) return requireAuth(req, res, next);
    const access = await getAccess(db, req.user.id);
    if (!access.isStaff)
      return next(new HttpError(403, 'FORBIDDEN', 'You don’t have access to this area.'));
    if ((await getSetting(db, 'auth.staffRequire2fa')) && req.user.two_factor_method === 'none') {
      return next(
        new HttpError(
          403,
          'MFA_ENROLLMENT_REQUIRED',
          'Set up two-factor authentication to use the admin panel.',
        ),
      );
    }
    req.access = access;
    next();
  };
}

/** Use after requireStaff. At least one of the permissions (a page makers and checkers share). */
export function requireAnyPermission(...keys) {
  return (req, _res, next) => {
    const have = new Set(req.access?.permissions || []);
    if (!keys.some((k) => have.has(k))) {
      return next(new HttpError(403, 'FORBIDDEN', 'You don’t have permission to do that.'));
    }
    next();
  };
}

/** Use after requireStaff. All listed permissions are required. */
export function requirePermission(...keys) {
  return (req, _res, next) => {
    const have = new Set(req.access?.permissions || []);
    if (!keys.every((k) => have.has(k))) {
      return next(new HttpError(403, 'FORBIDDEN', 'You don’t have permission to do that.'));
    }
    next();
  };
}
