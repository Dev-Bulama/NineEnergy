import { z } from './z.js';
import { normalizeNgPhone } from '../phone.js';
import { NIGERIAN_STATES } from '../constants.js';

const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address').max(190));

export const phoneSchema = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const n = normalizeNgPhone(v);
    if (!n) {
      ctx.addIssue({ code: 'custom', message: 'Enter a valid Nigerian phone number' });
      return z.NEVER;
    }
    return n;
  });

/** At least 8 characters with a letter and a number; ≤ 128 (argon2 input bound). */
export const passwordSchema = z
  .string()
  .min(8, 'Use at least 8 characters')
  .max(128, 'Use at most 128 characters')
  .regex(/[A-Za-z]/, 'Include at least one letter')
  .regex(/\d/, 'Include at least one number');

const name = (label) =>
  z
    .string()
    .trim()
    .min(2, `Enter your ${label}`)
    .max(80)
    .regex(/^[\p{L}][\p{L}' .-]*$/u, `Enter a valid ${label}`);

export const signupSchema = z.object({
  firstName: name('first name'),
  lastName: name('last name'),
  email,
  phone: phoneSchema,
  password: passwordSchema,
  referralCode: z
    .string()
    .trim()
    .toUpperCase()
    .max(16)
    .regex(/^[A-Z0-9]*$/, 'Invalid referral code')
    .optional()
    .or(z.literal('')),
  acceptTerms: z.literal(true, { error: 'You must accept the Terms and Privacy Policy' }),
  captchaToken: z.string().max(2048).optional(),
});

/** Joining as a marketer, from a customer account that has made purchases. */
export const marketerApplySchema = z.object({
  state: z.enum(NIGERIAN_STATES, { error: 'Choose your state' }),
  acceptTerms: z.literal(true, { error: 'Accept the marketer terms to continue' }),
});

/**
 * "Continue with Google". New accounts also send a phone number (and confirm their name and
 * the terms) on a second step; existing accounts only send the credential.
 */
export const googleSignInSchema = z.object({
  credential: z.string().min(20).max(4096),
  phone: phoneSchema.optional(),
  firstName: name('first name').optional(),
  lastName: name('last name').optional(),
  referralCode: z
    .string()
    .trim()
    .toUpperCase()
    .max(16)
    .regex(/^[A-Z0-9]*$/, 'Invalid referral code')
    .optional()
    .or(z.literal('')),
  acceptTerms: z.boolean().optional(),
  remember: z.boolean().optional().default(true),
});

/** Login identifier: email or phone. */
export const loginSchema = z.object({
  identifier: z.string().trim().min(3, 'Enter your email or phone number').max(190),
  password: z.string().min(1, 'Enter your password').max(128),
  remember: z.boolean().optional().default(true),
  captchaToken: z.string().max(2048).optional(),
});

export const codeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the 6-digit code');

export const verifyCodeSchema = z.object({ code: codeSchema });

export const mfaVerifySchema = z.object({
  mfaToken: z.string().min(10).max(2048),
  code: z
    .string()
    .trim()
    .regex(/^(\d{6}|[A-Za-z0-9]{5}-[A-Za-z0-9]{5})$/, 'Enter the 6-digit code or a recovery code'),
  rememberDevice: z.boolean().optional().default(false),
});

export const forgotPasswordSchema = z.object({ email });

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: passwordSchema,
});

/**
 * "Welcome back": customers brought over from the old app confirm their account with a code
 * sent to their email, then choose a password (and give a phone number if we have none).
 */
export const claimStartSchema = z.object({
  identifier: z.string().trim().min(3, 'Enter your email or phone number').max(190),
  haveCode: z.boolean().optional(),
});

export const claimConfirmSchema = z.object({
  identifier: z.string().trim().min(3).max(190),
  code: codeSchema,
  password: passwordSchema,
  phone: phoneSchema.optional(),
  acceptTerms: z.literal(true, { error: 'You must accept the Terms and Privacy Policy' }),
  remember: z.boolean().optional().default(true),
});

export const CLAIM_MESSAGE =
  'Welcome back to The Nine Energy. We’ve moved to a new, more secure platform. To keep your account and wallet safe, please confirm it’s you and set a new password. It takes less than a minute.';

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password').max(128),
  newPassword: passwordSchema,
});

export const pinSchema = z
  .string()
  .regex(/^\d{4}$/, 'PIN must be 4 digits')
  .refine((p) => !/^(\d)\1{3}$/.test(p) && !['1234', '4321', '0123', '9876'].includes(p), {
    message: 'Choose a less predictable PIN',
  });

export const setPinSchema = z.object({ pin: pinSchema, password: z.string().min(1).max(128) });
export const changePinSchema = z.object({
  currentPin: z.string().regex(/^\d{4}$/),
  pin: pinSchema,
});
export const resetPinSchema = z.object({ code: codeSchema, pin: pinSchema });

export const totpEnableSchema = z.object({ code: codeSchema });
export const disable2faSchema = z.object({
  password: z.string().min(1).max(128),
  code: codeSchema,
});
