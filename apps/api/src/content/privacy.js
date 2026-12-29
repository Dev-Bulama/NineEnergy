/**
 * Privacy Policy text (Nigeria Data Protection Act 2023). Describes what this platform
 * actually does with personal data; the business should have its adviser review it. Editable
 * in Admin › Content › Pages.
 */
export const PRIVACY_BODY = [
  {
    type: 'p',
    text: 'This policy explains what personal data The Nine Energy (“we”, “us”) collects when you use our website and mobile apps, why we collect it, who we share it with, how long we keep it and the rights you have under the Nigeria Data Protection Act 2023 (NDPA). By creating an account or using our services you confirm that you have read it.',
  },
  { type: 'h2', text: 'Data we collect' },
  {
    type: 'ul',
    items: [
      'Account details: your name, email address, phone number and password (stored only as a secure hash, never in readable form). If you sign in with Google, we receive your name, email address and Google account ID from Google.',
      'Security details: your transaction PIN (stored as a hash), two-factor settings, sign-in history, IP address and the devices you sign in from.',
      'Purchase details: the services you buy and the numbers you buy for, such as phone numbers, meter numbers, smartcard numbers and exam profile IDs, plus saved beneficiaries.',
      'Wallet and payment details: wallet funding, purchases, refunds, gift points, vouchers and referral rewards. Card payments are handled by our payment partner; we never see or store your full card number or CVV.',
      'Gift claims: the phone number a gift is sent to and, for gifts collected at our office, the name of the person collecting it.',
      'Profile photo, if you choose to add one.',
      'Bank details, only if you close your account and ask us to pay out your wallet balance.',
      'Support and feedback: messages you send us, tickets, reviews and job applications (including any CV you upload).',
      'Technical data: app version, device type, notification tokens and, with your consent, cookies that help us understand how the site is used. If you turn on fingerprint sign-in, your fingerprint stays on your phone: we never receive it.',
    ],
  },
  { type: 'h2', text: 'Why we use it' },
  {
    type: 'ul',
    items: [
      'To create and secure your account, and to deliver what you buy (performance of our contract with you).',
      'To keep records of payments and to prevent fraud and money laundering (legal obligation and legitimate interest).',
      'To send receipts, security alerts and service messages by email, SMS and push notification.',
      'To send offers and news, only where you have agreed; you can turn these off at any time in Settings › Notifications.',
      'To answer your questions, handle complaints and improve our services.',
    ],
  },
  { type: 'h2', text: 'Who we share it with' },
  {
    type: 'p',
    text: 'We share only what each partner needs to do its job, under contract, and we never sell your personal data.',
  },
  {
    type: 'ul',
    items: [
      'Service providers that complete your purchases (for example VTpass for airtime, data, electricity, TV and exam PINs).',
      'Payment partners that process wallet funding and bank transfers (for example Paystack).',
      'Messaging partners that deliver our emails, SMS (for example Termii) and push notifications (for example Google Firebase).',
      'Our hosting provider and, if you use it, the live-chat provider on our website.',
      'If you signed up with a marketer’s code, that marketer sees only your first name, the first letter of your last name, when you signed up and whether you have made a purchase.',
      'Regulators, law enforcement or courts, when the law requires it.',
    ],
  },
  {
    type: 'p',
    text: 'Some partners may process data outside Nigeria. Where they do, we rely on the safeguards the NDPA allows, such as adequacy decisions or contractual protections.',
  },
  { type: 'h2', text: 'How long we keep it' },
  {
    type: 'p',
    text: 'We keep your account data while your account is open. Records of payments and transactions are kept for as long as Nigerian law requires (generally at least five years), even after an account is closed. Other data is deleted or anonymised when we no longer need it.',
  },
  { type: 'h2', text: 'How we protect it' },
  {
    type: 'p',
    text: 'Data travels over encrypted connections (HTTPS). Passwords and PINs are hashed, sensitive numbers are encrypted at rest, staff access is limited by role and recorded in audit logs, and staff accounts use two-factor sign-in.',
  },
  { type: 'h2', text: 'Your rights' },
  {
    type: 'ul',
    items: [
      'Ask for a copy of the personal data we hold about you.',
      'Ask us to correct data that is wrong or incomplete (you can edit most of it in Settings › Profile).',
      'Ask us to delete your account and data (Settings › Profile › Delete account), subject to the records we must keep by law.',
      'Object to, or ask us to restrict, how we use your data, and withdraw any consent you have given.',
      'Ask for your data in a portable format.',
      'Complain to the Nigeria Data Protection Commission (NDPC) if you are unhappy with how we handle your data.',
    ],
  },
  { type: 'h2', text: 'Children' },
  {
    type: 'p',
    text: 'Our services are meant for adults. We do not knowingly collect personal data from children; if you believe a child has given us their data, contact us and we will delete it.',
  },
  { type: 'h2', text: 'Changes to this policy' },
  {
    type: 'p',
    text: 'We may update this policy. When we make important changes we will tell you on the website, in the app or by email.',
  },
  { type: 'h2', text: 'Contact us' },
  {
    type: 'p',
    text: 'For any privacy question or request, contact us using the details on our Contact page, or raise a support ticket from your account. We respond within the time the NDPA requires.',
  },
];
