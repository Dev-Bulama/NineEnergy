import { z } from './z.js';

/** Contact form — used by the API, web and mobile. */
export const contactSchema = z.object({
  name: z.string().trim().min(2, 'Please enter your name').max(120),
  email: z.email('Enter a valid email address').max(190),
  phone: z
    .string()
    .trim()
    .max(30)
    .regex(/^[+0-9 ()-]*$/, 'Enter a valid phone number')
    .optional()
    .or(z.literal('')),
  subject: z.string().trim().min(3, 'Subject is too short').max(200),
  message: z.string().trim().min(10, 'Message should be at least 10 characters').max(5000),
  website: z.string().max(0).optional().or(z.literal('')), // honeypot: must stay empty
});
