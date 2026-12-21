import { z } from './z.js';

/** Purchase request (web + mobile). Amounts are kobo. */
export const purchaseSchema = z.object({
  service: z.string().trim().min(2).max(80),
  variation: z.string().trim().max(120).optional(),
  beneficiary: z.string().trim().min(3, 'Enter a number').max(80),
  amount: z.number().int().positive().optional(),
  phone: z.string().trim().max(20).optional(),
  quantity: z.number().int().min(1).max(10).optional(),
  subscriptionType: z.enum(['renew', 'change']).optional(),
  pin: z.string().regex(/^\d{4}$/, 'Enter your 4-digit PIN'),
  saveBeneficiary: z.boolean().optional(),
  nickname: z.string().trim().max(60).optional(),
  promoCode: z
    .string()
    .trim()
    .max(30)
    .optional()
    .transform((v) => v || undefined),
});

export const quoteSchema = purchaseSchema
  .omit({ pin: true, saveBeneficiary: true, nickname: true })
  .extend({
    beneficiary: z.string().trim().max(80).optional(),
  });

export const verifySchema = z.object({
  service: z.string().trim().min(2).max(80),
  beneficiary: z.string().trim().min(3).max(80),
  variation: z.string().trim().max(120).optional(),
});
