import { PRIVACY_BODY } from './privacy.js';
import { TERMS_BODY, REFUND_BODY, GOLD_STARS_TERMS_BODY } from './legal.js';
/**
 * Default public-site content. Seeded with INSERT … IGNORE so admin edits are never
 * overwritten by a re-seed. This is real launch copy (not demo data), safe for production.
 * Legal pages (legal.js, privacy.js) describe what the platform actually does.
 */

export const DEFAULT_SETTINGS = [
  { key: 'site.name', value: 'The Nine Energy', is_public: true },
  { key: 'site.tagline', value: 'Oil • Gas • Electricity', is_public: true },
  { key: 'site.timezone', value: 'Africa/Lagos', is_public: true },
  { key: 'site.currency', value: 'NGN', is_public: true },
  { key: 'content.version', value: 1, is_public: true },
  { key: 'maintenance.enabled', value: false, is_public: true },
  {
    key: 'maintenance.message',
    value:
      'We’re doing some maintenance. Purchases and wallet funding are paused for a short while.',
    is_public: true,
  },
  // Mobile apps older than this are asked to update (426 from the API). Stage 13 apps send
  // X-App-Platform and X-App-Version.
  { key: 'app.minVersion', value: { ios: '1.0.0', android: '1.0.0' }, is_public: true },
  // Which server the mobile apps use. Apps ask the server they were built for (the live site)
  // and follow this. Blank live URL = this website. useTest sends every app to the test URL.
  { key: 'app.server', value: { liveUrl: '', testUrl: '', useTest: false }, is_public: true },
  // Feature switches. Gas & oil goes live in a later stage.
  {
    key: 'features',
    value: { scheduledPurchases: true, promoCodes: true, gasOil: false },
    is_public: true,
  },
  // Chat for the mobile apps (Stage 9): a chat page address set by the admin, and whether the
  // hosted /chat-widget page has a chatbot (kept in step by the scripts manager).
  { key: 'chat', value: { url: null, hosted: false }, is_public: true },
  // Withdrawals of earnings (referral rewards, and cashback paid before it was removed) to a bank account; every request
  // is approved by Finance. Amounts in kobo. Off until the business wants it (Settings › Platform).
  {
    key: 'withdrawals',
    value: { enabled: false, fee: 5000, min: 100000, maxPerDay: 5000000 },
    is_public: false,
  },
  // Marketers: customers who have made this many successful purchases can join and get a
  // marketer code. Tracking only (who signed up whom, and when); no commission is paid.
  { key: 'marketers', value: { enabled: true, minPurchases: 1 }, is_public: false },
  {
    key: 'giftShop',
    value: { enabled: true, pickupAddress: '', pickupHours: '' },
    is_public: false,
  },
  // Gold Stars promotion and prize draw: off until it has regulatory approval and published
  // terms. minFunding: the smallest wallet funding (kobo) that moves a star.
  {
    key: 'goldStars',
    value: { enabled: false, minFunding: 100000, termsUrl: '', permitNumber: '' },
    is_public: false,
  },
  // Reseller API (Stage 11): on/off and requests per minute per key.
  { key: 'resellerApi', value: { enabled: true, requestsPerMinute: 60 }, is_public: false },
  // Auth policy (admin-editable in Stage 7).
  { key: 'auth.lockout', value: { maxAttempts: 5, minutes: 15 }, is_public: false },
  { key: 'auth.pinLockout', value: { maxAttempts: 5, minutes: 30 }, is_public: false },
  // Sign-up verification codes: off by default; turn on in Admin › Settings › Security.
  { key: 'auth.requireEmailVerification', value: false, is_public: true },
  { key: 'auth.requirePhoneVerification', value: false, is_public: true },
  // "Continue with Google" on sign-in and sign-up: off until an admin adds a client ID.
  { key: 'auth.google', value: { enabled: false, clientId: '' }, is_public: false },
  { key: 'auth.staffRequire2fa', value: true, is_public: false },
  { key: 'auth.captchaAfterFailures', value: 3, is_public: false },
  // Sessions: "remember me" length, browser-session length, and staff idle sign-out.
  {
    key: 'auth.sessions',
    value: { rememberDays: 30, shortHours: 24, staffIdleMinutes: 30 },
    is_public: false,
  },
  // Wallet funding (admin-editable; see docs/stages/STAGE-04.md — confirm before go-live).
  // Fee rules mirror Paystack's published local pricing; bearer 'customer' grosses up so the
  // platform is neutral, 'platform' absorbs gateway fees.
  { key: 'wallet.feeBearer', value: 'customer', is_public: true },
  {
    key: 'wallet.fees',
    is_public: true,
    value: {
      checkout: { bps: 150, flat: 10000, flatFrom: 250000, cap: 200000 },
      virtual_account: { bps: 100, flat: 0, flatFrom: 0, cap: 30000 },
    },
  },
  { key: 'wallet.limits', value: { minFunding: 10000, maxFunding: 50000000 }, is_public: true },
  // Purchases (Stage 5). Placeholder values: confirm before go-live.
  { key: 'purchases.limits', value: { maxPerTransaction: 50000000 }, is_public: true },
  // Stage 6 user features. Placeholder values: confirm before go-live.
  // Support SLA (Stage 7): hours to reply after a customer's message, by priority.
  { key: 'support.sla', value: { high: 2, normal: 8, low: 24 }, is_public: false },
  { key: 'notifications.thresholds', value: { lowBalance: 50000 }, is_public: false },
  // One spending limit for every customer (there are no verification tiers). dailyLimit:
  // purchases per Lagos calendar day; maxBalance: card/bank funding is refused above it
  // (null = no cap). Kobo.
  { key: 'spend.limits', value: { dailyLimit: 500000000, maxBalance: null }, is_public: false },
  {
    // Old CBN-style tiers, no longer used (kept so older databases still read). dailyLimit: purchases per Lagos calendar day; maxBalance: card/bank
    // funding is refused above it (null = no cap). Kobo.
    key: 'kyc.tiers',
    is_public: true,
    value: {
      1: {
        label: 'Tier 1',
        requirement: 'Verified email and phone',
        dailyLimit: 5000000,
        maxBalance: 30000000,
      },
      2: { label: 'Tier 2', requirement: 'BVN or NIN', dailyLimit: 20000000, maxBalance: 50000000 },
      3: {
        label: 'Tier 3',
        requirement: 'Address and a photo ID',
        dailyLimit: 500000000,
        maxBalance: null,
      },
    },
  },
  {
    key: 'referrals',
    is_public: true,
    value: {
      enabled: true,
      trigger: 'first_funding', // or first_purchase
      minAmount: 100000,
      referrerBonus: 10000,
      refereeBonus: 0,
    },
  },
  {
    key: 'scheduled.purchases',
    value: { reminderHoursBefore: 24, maxActivePerUser: 20 },
    is_public: true,
  },
  { key: 'vtpass.float', value: { floatWarningRatio: 1.2 }, is_public: false },
  {
    key: 'vtpass.sync',
    value: { catalogue: 'daily', balanceEveryMinutes: 15, requery: true },
    is_public: false,
  },
  {
    key: 'wallet.virtualAccounts',
    value: { enabled: true, preferredBank: 'wema-bank' },
    is_public: true,
  },
  {
    key: 'payments.webhookIpAllowlist',
    value: ['52.31.139.75', '52.49.173.169', '52.214.14.220'],
    is_public: false,
  },
  {
    key: 'site.contact',
    is_public: true,
    value: {
      phone: '',
      whatsapp: '',
      email: 'support@thenineenergy.com',
      address: 'Nigeria',
      hours: 'Support available 24/7',
    },
  },
  {
    key: 'site.social',
    is_public: true,
    value: { facebook: '', instagram: '', x: '', linkedin: '', tiktok: '' },
  },
  {
    key: 'site.seo',
    is_public: true,
    value: {
      title: 'The Nine Energy | Buy Electricity, Data, Airtime, Gas & Oil',
      description:
        'Buy electricity tokens, data, airtime, gas, oil and more, quickly, securely and at the best rates with The Nine Energy.',
      ogImage: '/brand/icon-512.png',
    },
  },
];

export const LANDING_SERVICES = [
  { slug: 'electricity', title: 'Electricity Token', subtitle: 'Buy prepaid tokens', icon: 'zap' },
  { slug: 'data', title: 'Data Bundles', subtitle: 'Stay connected', icon: 'globe' },
  { slug: 'airtime', title: 'Airtime Top-Up', subtitle: 'Top up instantly', icon: 'phone' },
  { slug: 'gas', title: 'Gas Payment', subtitle: 'Pay with ease', icon: 'flame' },
  { slug: 'oil', title: 'Oil Payment', subtitle: 'Fuel your journey', icon: 'droplet' },
  {
    slug: '',
    title: 'And More Utilities',
    subtitle: 'More services',
    icon: 'grid',
    href: '/services',
  },
];

export const SERVICE_PAGES = [
  {
    slug: 'electricity',
    icon: 'zap',
    title: 'Electricity Tokens',
    headline: 'Buy prepaid electricity tokens in seconds',
    summary:
      'Recharge prepaid meters or pay postpaid bills for every major DisCo in Nigeria. Your token is delivered instantly on screen, by SMS and by email.',
    features: [
      'All DisCos: AEDC, IKEDC, EKEDC, IBEDC, KEDCO, PHED, JED, KAEDCO, EEDC, BEDC, YEDC, ABA',
      'Prepaid and postpaid meters',
      'Meter verification shows the customer name before you pay',
      'Save meters as beneficiaries and repeat purchases in one tap',
    ],
  },
  {
    slug: 'data',
    icon: 'globe',
    title: 'Data Bundles',
    headline: 'Affordable data for every network',
    summary:
      'Buy data plans for MTN, Airtel, Glo and 9mobile, plus Smile and Spectranet, at great rates.',
    features: [
      'Daily, weekly and monthly plans',
      'SME and gifting plans where available',
      'Instant delivery',
    ],
  },
  {
    slug: 'airtime',
    icon: 'phone',
    title: 'Airtime Top-Up',
    headline: 'Top up any phone, instantly',
    summary: 'Recharge MTN, Airtel, Glo and 9mobile lines from your wallet in a few taps.',
    features: ['All Nigerian networks', 'International airtime', 'Bulk top-up for businesses'],
  },
  {
    slug: 'gas',
    icon: 'flame',
    title: 'Cooking Gas (LPG)',
    headline: 'Gas refill and cylinder delivery to your door',
    summary:
      'Order an LPG refill or a new cylinder, choose a delivery slot and track your order until it arrives.',
    features: [
      'Cylinder sizes from 3 kg to 50 kg',
      'Refill or new cylinder',
      'Live order tracking',
      'Proof of delivery with OTP',
    ],
  },
  {
    slug: 'oil',
    icon: 'droplet',
    title: 'Fuel, Diesel & Engine Oil',
    headline: 'Fuel and diesel delivered where you need it',
    summary:
      'Order PMS, diesel (AGO) or engine oil for homes, businesses, estates and generators, with scheduled delivery.',
    features: [
      'Order by litres or amount',
      'Business and estate accounts',
      'Same tracking as gas orders',
    ],
  },
  {
    slug: 'tv',
    icon: 'tv',
    title: 'TV Subscription',
    headline: 'Renew DStv, GOtv, Startimes and Showmax',
    summary: 'Renew your bouquet or change plans with smartcard verification before payment.',
    features: ['Renew or change bouquet', 'Smartcard verification', 'Auto-renew reminders'],
  },
  {
    slug: 'education',
    icon: 'graduation-cap',
    title: 'Education PINs',
    headline: 'WAEC and JAMB PINs, instantly',
    summary: 'Buy WAEC result checkers, WAEC registration PINs and JAMB e-PINs.',
    features: ['WAEC result checker', 'WAEC registration', 'JAMB PIN vending'],
  },
  {
    slug: 'insurance',
    icon: 'shield',
    title: 'Insurance',
    headline: 'Third-party motor insurance and more',
    summary: 'Buy third-party motor insurance and other covers in minutes.',
    features: ['Third-party motor insurance', 'Certificates by email'],
  },
];

export const DEFAULT_BLOCKS = {
  'landing.hero': {
    style: 'A', // 'A' = woman holding phone (01), 'B' = house + bulb + cylinder + nozzle (02)
    badges: ['Fast', 'Secure', 'Reliable'],
    titleTop: 'The Nine Energy',
    titleHighlight: { A: 'Powering Your Life', B: 'Powering Your World' },
    subtitle:
      'Buy Electricity Token, Data, Airtime, Gas, Oil and more, quickly, securely and at the best rates!',
    primaryCta: { label: 'Get Started Now', href: '/signup' },
    secondaryCta: { label: 'Watch How It Works', href: '#how-it-works' },
    slogan: 'Top Up. Pay Bills. Live Better.',
    images: {
      A: {
        src: '/img/hero-a.webp',
        fallback: '/img/hero-a.jpg',
        alt: 'Smiling customer holding The Nine Energy app',
      },
      B: {
        src: '/img/hero-b.webp',
        fallback: '/img/hero-b.jpg',
        alt: 'A lit home with a bulb, gas cylinder and fuel nozzle beside The Nine Energy app',
      },
    },
  },
  'landing.services': LANDING_SERVICES,
  'landing.trust': {
    items: [
      { icon: 'shield-check', title: '100% Secure', subtitle: 'Transactions' },
      { icon: 'zap', title: 'Instant', subtitle: 'Delivery' },
      { icon: 'headphones', title: '24/7', subtitle: 'Customer Support' },
      { icon: 'thumbs-up', title: 'Best Rates', subtitle: 'Always' },
    ],
    ribbon: { title: 'Trusted by Millions', subtitle: 'Across Nigeria and Beyond' },
  },
  'landing.steps': {
    title: 'Simple. Fast. Reliable.',
    subtitle: 'Top up your utilities in just a few clicks.',
    cta: { label: 'Get Started Now', href: '/signup' },
    steps: [
      { icon: 'user', title: 'Create Account', subtitle: '(or Login)' },
      { icon: 'credit-card', title: 'Select Service &', subtitle: 'Enter Details' },
      { icon: 'check-circle', title: 'Make Payment &', subtitle: 'Get Confirmation' },
    ],
    image: { src: '/img/steps-art.webp', fallback: '/img/steps-art.jpg', alt: '' },
  },
  'landing.why': {
    title: 'Why Choose',
    highlight: 'The Nine Energy?',
    subtitle: 'Enjoy a seamless and reliable utility purchase experience.',
    items: [
      {
        icon: 'timer',
        title: 'Fast & Easy Transactions',
        body: 'Pay any bill in under a minute from one wallet.',
      },
      {
        icon: 'lock',
        title: 'Secure & Trusted Platform',
        body: 'Transaction PIN, encrypted data and a double-entry wallet ledger.',
      },
      {
        icon: 'handshake',
        title: 'Excellent Customer Support',
        body: 'Real people on chat, phone, email and WhatsApp.',
      },
    ],
  },
  // Empty by default: only real customer testimonials should be published (admin CMS).
  'landing.testimonials': { title: 'What our customers say', items: [] },
  'services.pages': SERVICE_PAGES,
  'footer.links': {
    columns: [
      {
        title: 'Services',
        links: SERVICE_PAGES.slice(0, 6).map((s) => ({
          label: s.title,
          href: `/services/${s.slug}`,
        })),
      },
      {
        title: 'Company',
        links: [
          { label: 'About Us', href: '/about' },
          { label: 'FAQs', href: '/faqs' },
          { label: 'Blog', href: '/blog' },
          { label: 'Careers', href: '/careers' },
          { label: 'Marketers', href: '/marketers' },
          { label: 'Gift shop', href: '/gift-shop' },
          { label: 'Reviews', href: '/reviews' },
          { label: 'Contact', href: '/contact' },
        ],
      },
      {
        title: 'Legal',
        links: [
          { label: 'Terms of Service', href: '/terms' },
          { label: 'Privacy Policy', href: '/privacy' },
          { label: 'Refund Policy', href: '/refund-policy' },
          { label: 'Gold Stars terms', href: '/gold-stars-terms' },
          { label: 'Delete your account', href: '/delete-account' },
        ],
      },
    ],
    note: 'Top Up. Pay Bills. Live Better.',
  },
};

/** Google Play asks for a public page explaining how to delete an account. */
export const DELETE_ACCOUNT_BODY = [
  {
    type: 'p',
    text: 'You can ask us to delete your The Nine Energy account, and the personal data linked to it, at any time. The same account is used on the website and in the Android and iPhone apps.',
  },
  { type: 'h2', text: 'In the app or on the website' },
  {
    type: 'ol',
    items: [
      'Sign in to The Nine Energy app, or to thenineenergy.com.',
      'Open Settings, then Profile.',
      'Under "Delete account", enter your password and confirm.',
    ],
  },
  { type: 'h2', text: 'If you can’t sign in' },
  {
    type: 'p',
    text: 'Email support@thenineenergy.com from the email address on your account, with the subject "Delete my account". We may ask you to confirm it’s you.',
  },
  { type: 'h2', text: 'What happens next' },
  {
    type: 'ul',
    items: [
      'Our team contacts you within 30 days to settle any wallet balance, then closes the account.',
      'You can cancel the request in Settings › Profile until the account is closed.',
      'Records of payments and transactions are kept for as long as Nigerian law requires, as explained in our Privacy Policy (thenineenergy.com/privacy). Other personal data is deleted or anonymised.',
    ],
  },
];

export const DEFAULT_PAGES = [
  {
    slug: 'about',
    title: 'About The Nine Energy',
    seo_title: 'About Us | The Nine Energy',
    seo_description:
      'The Nine Energy makes paying for electricity, data, airtime, gas and fuel simple, fast and secure for every Nigerian home and business.',
    body: [
      {
        type: 'p',
        text: 'The Nine Energy is a Nigerian utilities and bills-payment platform for Oil, Gas and Electricity. We bring the everyday energy and connectivity needs of homes and businesses into one simple wallet.',
      },
      { type: 'h2', text: 'What we do' },
      {
        type: 'ul',
        items: [
          'Electricity tokens and postpaid bills for every DisCo',
          'Airtime and data for all networks',
          'TV subscriptions, education PINs and insurance',
          'Cooking gas (LPG) refill and cylinder delivery',
          'Fuel, diesel and engine oil delivery',
        ],
      },
      { type: 'h2', text: 'Our promise' },
      {
        type: 'p',
        text: 'Fast delivery, fair prices, secure payments and support that actually answers. Top Up. Pay Bills. Live Better.',
      },
    ],
  },
  {
    slug: 'terms',
    title: 'Terms of Service',
    seo_title: 'Terms of Service | The Nine Energy',
    seo_description: 'Terms governing the use of The Nine Energy website and apps.',
    body: TERMS_BODY,
  },
  {
    slug: 'privacy',
    title: 'Privacy Policy',
    seo_title: 'Privacy Policy | The Nine Energy',
    seo_description:
      'How The Nine Energy collects, uses and protects your personal data (NDPA 2023).',
    body: PRIVACY_BODY,
  },
  {
    slug: 'gold-stars-terms',
    title: 'Gold Stars: terms and conditions',
    seo_title: 'Gold Stars terms and conditions | The Nine Energy',
    seo_description: 'How the Gold Stars promotion and prize draw work, and who can take part.',
    body: GOLD_STARS_TERMS_BODY,
  },
  {
    slug: 'delete-account',
    title: 'Delete your account',
    seo_title: 'Delete your account | The Nine Energy',
    seo_description: 'How to ask The Nine Energy to delete your account and personal data.',
    body: DELETE_ACCOUNT_BODY,
  },
  {
    slug: 'refund-policy',
    title: 'Refund Policy',
    seo_title: 'Refund Policy | The Nine Energy',
    seo_description: 'When and how purchases on The Nine Energy are refunded.',
    body: REFUND_BODY,
  },
];

export const DEFAULT_FAQS = [
  {
    category: 'General',
    question: 'What can I pay for on The Nine Energy?',
    answer:
      'Electricity tokens and bills, airtime, data, TV subscriptions, education PINs, insurance, cooking gas delivery and fuel/diesel delivery.',
  },
  {
    category: 'Wallet',
    question: 'How do I fund my wallet?',
    answer:
      'Fund with your debit card, bank transfer or USSD. You also get a dedicated account number: any transfer to it credits your wallet automatically.',
  },
  {
    category: 'Electricity',
    question: 'How fast will I get my electricity token?',
    answer:
      'Usually instantly. The token shows on screen and is sent by SMS and email. If your DisCo is slow, we keep checking and notify you the moment it arrives.',
  },
  {
    category: 'Payments',
    question: 'What happens if a purchase fails?',
    answer: 'Failed purchases are refunded to your wallet automatically and you are notified.',
  },
  {
    category: 'Security',
    question: 'Is my money safe?',
    answer:
      'Every purchase needs your transaction PIN (or biometrics on mobile). Payments go through licensed payment providers and your data is encrypted.',
  },
  {
    category: 'Gas & Oil',
    question: 'Which areas do you deliver gas and fuel to?',
    answer:
      'Delivery zones and fees are shown when you place an order. We are adding new areas regularly.',
  },
  {
    category: 'Account',
    question: 'Can I save my meter number or phone numbers?',
    answer: 'Yes. Save them as beneficiaries with a nickname and repeat purchases in one tap.',
  },
  {
    category: 'Business',
    question: 'Do you offer reseller or agent pricing?',
    answer:
      'Yes. Request an agent or reseller upgrade from your profile. Approved accounts get tier pricing and API access.',
  },
];
