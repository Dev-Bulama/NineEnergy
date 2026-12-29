/**
 * Demo responses for the screenshot preview. Nothing here reaches a server; the numbers are
 * made up and only ever appear in docs/screenshots.
 */
const phoneFields = [
  {
    key: 'beneficiary',
    label: 'Phone number',
    type: 'phone',
    required: true,
    placeholder: '0803 123 4567',
  },
  { key: 'amount', label: 'Amount', type: 'amount', required: true },
];
const net = (code, shortName, extra = {}) => ({
  code,
  shortName,
  name: `${shortName} Airtime`,
  verify: 'none',
  minAmount: 5000,
  variations: [],
  fields: phoneFields,
  ...extra,
});
const dataPlans = [
  { code: '1gb', name: '1GB – 1 day', fixedPrice: true, price: 35000 },
  { code: '2gb', name: '2GB – 7 days', fixedPrice: true, price: 75000 },
  { code: '5gb', name: '5GB – 30 days', fixedPrice: true, price: 250000 },
  { code: '10gb', name: '10GB – 30 days', fixedPrice: true, price: 450000 },
];
const dataFields = [
  { key: 'beneficiary', label: 'Phone number', type: 'phone', required: true },
  { key: 'variation', label: 'Data plan', type: 'variation', required: true },
];
export const CATALOGUE = {
  categories: [
    {
      slug: 'airtime',
      name: 'Airtime',
      icon: 'smartphone',
      services: [
        net('mtn', 'MTN'),
        net('airtel', 'Airtel'),
        net('glo', 'Glo'),
        net('etisalat', '9mobile'),
      ],
    },
    {
      slug: 'data',
      name: 'Data',
      icon: 'wifi',
      services: ['mtn', 'airtel', 'glo', 'etisalat'].map((c, i) => ({
        code: `${c}-data`,
        shortName: ['MTN', 'Airtel', 'Glo', '9mobile'][i],
        name: 'Data',
        verify: 'none',
        minAmount: 0,
        variations: dataPlans,
        fields: dataFields,
      })),
    },
    {
      slug: 'electricity-bill',
      name: 'Electricity',
      icon: 'zap',
      services: ['Ikeja Electric', 'Eko Electric', 'Abuja Electric', 'Kano Electric'].map((n) => ({
        code: n.toLowerCase().replace(' ', '-'),
        shortName: n,
        name: n,
        verify: 'meter',
        minAmount: 100000,
        variations: [
          { code: 'prepaid', name: 'Prepaid', fixedPrice: false, price: null },
          { code: 'postpaid', name: 'Postpaid', fixedPrice: false, price: null },
        ],
        fields: [
          { key: 'beneficiary', label: 'Meter number', type: 'meter', required: true },
          { key: 'variation', label: 'Meter type', type: 'variation', required: true },
          { key: 'amount', label: 'Amount', type: 'amount', required: true },
        ],
      })),
    },
    {
      slug: 'tv-subscription',
      name: 'TV',
      icon: 'tv',
      services: [
        ['dstv', 'DStv'],
        ['gotv', 'GOtv'],
        ['startimes', 'StarTimes'],
      ].map(([code, shortName]) => ({
        code,
        shortName,
        name: shortName,
        verify: 'smartcard',
        minAmount: 0,
        variations: [
          { code: 'compact', name: 'Compact', fixedPrice: true, price: 1570000 },
          { code: 'premium', name: 'Premium', fixedPrice: true, price: 3700000 },
        ],
        fields: [
          {
            key: 'beneficiary',
            label: 'Smartcard / IUC number',
            type: 'smartcard',
            required: true,
          },
          { key: 'variation', label: 'Bouquet', type: 'variation', required: true },
        ],
      })),
    },
    {
      slug: 'education',
      name: 'Education',
      icon: 'graduation-cap',
      services: [
        {
          code: 'waec',
          shortName: 'WAEC',
          name: 'WAEC result checker',
          verify: 'none',
          minAmount: 0,
          variations: [
            { code: 'pin', name: 'Result checker PIN', fixedPrice: true, price: 400000 },
          ],
          fields: [
            { key: 'variation', label: 'Product', type: 'variation', required: true },
            { key: 'quantity', label: 'Quantity', type: 'quantity', required: true },
          ],
        },
      ],
    },
  ],
};

const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();
const svc = (code) => {
  for (const c of CATALOGUE.categories) {
    const s = c.services.find((x) => x.code === code);
    if (s) return { code: s.code, shortName: s.shortName, name: s.name, category: c.slug };
  }
  return null;
};
const tx = (reference, code, amount, status, min, extra = {}) => ({
  reference,
  service: svc(code),
  beneficiary: '08031234567',
  amount,
  fee: 0,
  discount: 0,
  promoDiscount: 0,
  cashback: 0,
  total: amount,
  status,
  createdAt: ago(min),
  ...extra,
});
export const TXS = [
  tx('NE-7Q2M4K', 'ikeja-electric', 500000, 'successful', 25, {
    beneficiary: '45071234567',
    variation: 'Prepaid',
    customerName: 'ADA OBI',
    customerAddress: '12 Allen Avenue, Ikeja',
    units: '41.3 kWh',
    secrets: { token: '41930512778602943187' },
  }),
  tx('NE-5H8D2P', 'mtn', 100000, 'successful', 180),
  tx('NE-9C3T6W', 'dstv', 1570000, 'pending', 600, {
    beneficiary: '7032145698',
    variation: 'Compact',
  }),
  tx('NE-2B7N1X', 'airtel-data', 250000, 'successful', 1500, { variation: '5GB – 30 days' }),
  tx('NE-4F6R8Z', 'glo', 50000, 'failed', 3000, {
    message: 'The network did not respond. Your wallet was refunded.',
  }),
];

const USER = {
  id: 'u1',
  customerId: 'NE-104857',
  firstName: 'Ada',
  lastName: 'Obi',
  email: 'ada.obi@example.com',
  phone: '+2348031234567',
  needsVerification: false,
  verificationRequired: { email: true, phone: true },
  twoFactorMethod: null,
  hasPin: true,
  referralCode: 'ADA4821',
  pricingTier: 'customer',
  avatarUrl: null,
  deletionRequestedAt: null,
  status: 'active',
};

/** Demo banners, as Admin › Content would set them up. */
const BANNERS = () => {
  const img = (f, alt) => ({ mobile: `${location.origin}/demo/${f}`, alt });
  return {
    version: 2,
    announcements: [
      {
        id: 31,
        title: 'Planned maintenance',
        body: 'Ikeja Electric tokens may be slow on Sunday, 2am to 3am.',
        dismissible: true,
        style: { tone: 'warning' },
      },
    ],
    marquee: [{ id: 32, body: 'New: pay DStv and GOtv in seconds. Data from ₦100.' }],
    hero: {
      dashboard: [
        {
          id: 33,
          title: 'Never run out of light',
          body: 'Set an automatic top-up for your meter.',
          image: img('hero-power.svg', ''),
          cta: { kind: 'internal', text: 'Set it up', href: '/app/scheduled' },
        },
        {
          id: 34,
          title: '1.5GB MTN data, ₦1,000',
          body: 'This week only.',
          image: img('hero-data.svg', ''),
          cta: { kind: 'service', text: 'Buy data', category: 'data', service: 'mtn-data' },
        },
      ],
    },
    inline: {
      app_home: [
        {
          id: 35,
          title: 'Refer a friend, get ₦500',
          body: 'When they make their first purchase.',
          cta: { kind: 'internal', text: 'Invite friends', href: '/app/referrals' },
        },
      ],
      purchase_success: [],
      receipt: [],
    },
    popups: state0.popup
      ? [
          {
            id: 36,
            title: 'Give ₦500, get ₦500',
            body: 'Share your code. When a friend buys for the first time, you both get ₦500 in your wallet.',
            image: img('popup-referral.svg', 'A gift box'),
            cta: { kind: 'internal', text: 'Get my code', href: '/app/referrals' },
            allowNeverAgain: true,
            frequency: { kind: 'once' },
          },
        ]
      : [],
  };
};
let state0 = {};

export function routes(state) {
  state0 = state;
  const user = { ...USER, ...state.user };
  return {
    'GET /bootstrap': {
      maintenance: false,
      minAppVersion: { ios: '1.0.0', android: '1.0.0' },
      features: { goldStars: true },
      chat: { url: 'https://chat.example/widget' },
      site: { contact: { phone: '0700 000 0009', email: 'help@thenineenergy.com' } },
      ...state.boot,
    },
    'GET /auth/me': { user },
    'GET /dashboard': { balance: 1_254_000, unread: 3, recent: TXS.slice(0, 4) },
    'GET /catalogue': CATALOGUE,
    'GET /beneficiaries': {
      items: [
        {
          id: 1,
          beneficiary: '08031234567',
          nickname: 'My line',
          service: 'mtn',
          category: 'airtime',
          serviceName: 'MTN',
          variation: null,
        },
        {
          id: 2,
          beneficiary: '08129876543',
          nickname: 'Mum',
          service: 'airtel',
          category: 'airtime',
          serviceName: 'Airtel',
          variation: null,
        },
        {
          id: 3,
          beneficiary: '45071234567',
          nickname: 'Home meter',
          service: 'ikeja-electric',
          category: 'electricity-bill',
          serviceName: 'Ikeja Electric',
          variation: 'prepaid',
        },
        {
          id: 4,
          beneficiary: '7032145698',
          nickname: null,
          service: 'dstv',
          category: 'tv-subscription',
          serviceName: 'DStv',
          variation: 'compact',
        },
      ],
    },
    'POST /purchases/quote': (b) => ({
      quote: { amount: b.amount || 1570000, fee: 0, discount: 0, total: b.amount || 1570000 },
      balance: 1_254_000,
    }),
    'POST /purchases/verify': {
      verification: {
        ok: true,
        customerName: 'ADA OBI',
        address: '12 Allen Avenue, Ikeja',
        minimumAmount: 100000,
      },
    },
    'GET /transactions': { items: TXS, total: TXS.length, page: 1, pageSize: 20 },
    'GET /transactions/:ref': (_b, ref) => ({
      transaction: TXS.find((t) => t.reference === ref) || TXS[0],
    }),
    'GET /wallet': {
      balance: 1_254_000,
      status: 'active',
      currency: 'NGN',
      virtualAccountsEnabled: true,
      virtualAccount: {
        accountNumber: '9012345678',
        accountName: 'The Nine Energy – Ada Obi',
        bankName: 'Wema Bank',
      },
      funding: { bearer: 'customer', limits: { minFunding: 10000, maxFunding: 100_000_000 } },
    },
    'GET /wallet/quote': (_b, _r, qs) => {
      const a = Number(qs.get('amount'));
      const fee = Math.round(a * 0.015);
      return { amount: a, fee, gross: a + fee, bearer: 'customer' };
    },
    'GET /wallet/history': {
      items: [
        {
          id: 1,
          type: 'funding',
          label: 'Wallet funding',
          description: 'Bank transfer from ADA OBI',
          amount: 1_000_000,
          direction: 'credit',
          balanceAfter: 1_254_000,
          createdAt: ago(20),
        },
        {
          id: 2,
          type: 'purchase',
          label: 'Purchase',
          description: 'Ikeja Electric · 45071234567',
          amount: -500_000,
          direction: 'debit',
          balanceAfter: 254_000,
          createdAt: ago(25),
        },
        {
          id: 3,
          type: 'bonus',
          label: 'Bonus',
          description: 'Referral bonus',
          amount: 50_000,
          direction: 'credit',
          balanceAfter: 754_000,
          createdAt: ago(900),
        },
      ],
      total: 3,
      page: 1,
      pageSize: 20,
    },
    'POST /wallet/fundings/:ref/verify': {
      funding: { reference: 'WF-1', status: 'successful', amount: 500_000 },
      balance: 1_754_000,
    },
    'GET /notifications': {
      unread: 3,
      nextBefore: null,
      items: [
        {
          id: 3,
          category: 'transaction',
          title: 'Electricity token ready',
          body: 'Your Ikeja Electric token for ₦5,000 is ready.',
          link: '/app/transactions/NE-7Q2M4K',
          readAt: null,
          createdAt: ago(25),
        },
        {
          id: 2,
          category: 'wallet',
          title: 'Wallet funded',
          body: '₦10,000 was added to your wallet by bank transfer.',
          link: '/app/wallet',
          readAt: null,
          createdAt: ago(20),
        },
        {
          id: 1,
          category: 'promotions',
          title: 'Weekend data deal',
          body: 'Get 10% cashback on data this weekend.',
          link: '/app/services',
          readAt: null,
          createdAt: ago(800),
        },
        {
          id: 0,
          category: 'security',
          title: 'New sign-in',
          body: 'Your account was used to sign in on an Android phone.',
          link: '/app/settings/security',
          readAt: ago(2000),
          createdAt: ago(2100),
        },
      ],
    },
    'GET /support/tickets': {
      items: [
        {
          reference: 'TK-3081',
          subject: 'DStv not renewed yet',
          category: 'transaction',
          status: 'awaiting_customer',
          lastMessageAt: ago(40),
          createdAt: ago(400),
        },
        {
          reference: 'TK-2950',
          subject: 'Change my phone number',
          category: 'account',
          status: 'closed',
          lastMessageAt: ago(9000),
          createdAt: ago(9500),
        },
      ],
    },
    'GET /support/tickets/:ref': {
      ticket: {
        reference: 'TK-3081',
        subject: 'DStv not renewed yet',
        category: 'transaction',
        status: 'awaiting_customer',
        transactionReference: 'NE-9C3T6W',
        messages: [
          {
            id: 1,
            fromStaff: false,
            author: 'Ada',
            body: 'I paid for DStv Compact this morning but it still shows pending.',
            attachments: [],
            createdAt: ago(400),
          },
          {
            id: 2,
            fromStaff: true,
            author: 'Support team',
            body: 'Thanks Ada. DStv confirmed the payment, your decoder will refresh within 15 minutes. Please leave it on channel 100.',
            attachments: [],
            createdAt: ago(40),
          },
        ],
      },
    },
    'GET /profile': {
      user,
      profile: { address: '12 Allen Avenue', city: 'Ikeja', state: 'Lagos' },
    },
    'GET /account/sessions': {
      sessions: [
        { id: 's1', device: 'Android phone', current: true, lastActiveAt: ago(1) },
        { id: 's2', device: 'Chrome on Windows', current: false, lastActiveAt: ago(300) },
        { id: 's3', device: 'iPhone', current: false, lastActiveAt: ago(4000) },
      ],
    },
    'GET /scheduled-purchases': {
      items: [
        {
          id: 1,
          label: 'Mum’s airtime',
          service: { name: 'Airtel Airtime' },
          beneficiary: '08129876543',
          amount: 200_000,
          frequency: 'weekly',
          dayOfWeek: 1,
          timeOfDay: '09:00',
          status: 'active',
          nextRunAt: new Date(Date.now() + 3 * 864e5).toISOString(),
        },
        {
          id: 2,
          label: null,
          service: { name: 'DStv' },
          variationName: 'Compact',
          beneficiary: '7032145698',
          amount: 1_570_000,
          frequency: 'monthly',
          dayOfMonth: 25,
          timeOfDay: '08:00',
          status: 'paused',
          nextRunAt: null,
        },
      ],
    },
    'GET /referrals': {
      code: 'ADA4821',
      joined: 4,
      rewarded: 2,
      earned: 100_000,
      program: { enabled: true, minAmount: 100_000, referrerBonus: 50_000, refereeBonus: 20_000 },
      history: [
        { name: 'Tunde B.', amount: 50_000, status: 'credited', at: ago(900) },
        { name: 'Ngozi E.', amount: 50_000, status: 'credited', at: ago(5000) },
        { name: 'Musa K.', amount: 0, status: 'pending', at: ago(8000) },
      ],
    },
    'GET /waitlist/me': { items: [] },
    'GET /stars': (() => {
      const steps = state.starSteps ?? 7;
      const stars = Array.from({ length: 5 }, (_, i) => {
        let level = 0;
        for (let k = 0; k < 3; k++) if (steps >= i + 1 + 5 * k) level = k + 1;
        return ['blank', 'black', 'blue', 'gold'][level];
      });
      return {
        enabled: true,
        minFunding: 100_000,
        termsUrl: '/gold-stars-terms',
        permitNumber: null,
        steps,
        stars,
        canEnter: steps >= 15,
        draw: {
          id: 'd1',
          title: 'January Gold Stars draw',
          prize: 'Example prize (set by admin for each draw)',
          winners: 3,
          closesAt: new Date(Date.now() + 9 * 86_400_000).toISOString(),
        },
        entries:
          steps >= 15
            ? [
                {
                  id: 'e1',
                  draw: 'December Gold Stars draw',
                  at: ago(60 * 24 * 20),
                  result: 'not_drawn',
                },
              ]
            : [],
      };
    })(),
    'GET /gift-shop': {
      enabled: true,
      balance: 42,
      purchasesCounted: 42,
      vouchers: [],
      pickup: { address: 'The Nine Energy office', hours: 'Mon–Fri 9am–5pm' },
      items: [
        {
          id: 'g1',
          kind: 'data',
          name: 'MTN 1.5GB data',
          description: '30 days, any MTN line.',
          points: 30,
          image: null,
          inStock: true,
        },
        {
          id: 'g2',
          kind: 'physical',
          name: '20,000mAh power bank',
          description: 'Fast charging, two USB ports.',
          points: 150,
          image: '/demo/gift-powerbank.svg',
          inStock: true,
        },
        {
          id: 'g3',
          kind: 'airtime',
          name: '₦500 airtime',
          description: 'Any network.',
          points: 50,
          image: null,
          inStock: true,
        },
      ],
      redemptions: [],
    },
    'GET /blog': {
      page: 1,
      pages: 1,
      total: 3,
      categories: ['News', 'Tips'],
      items: [
        {
          slug: 'make-your-units-last',
          title: 'Five ways to make your electricity units last longer',
          excerpt: 'Small changes at home that stretch every token you buy.',
          category: 'Tips',
          cover: { mobileFallback: '/demo/blog-power.svg', alt: '' },
          author: 'The Nine Energy team',
          publishedAt: ago(60 * 24),
        },
        {
          slug: 'gift-shop-is-here',
          title: 'Earn a gift point with every purchase',
          excerpt: 'Swap points for airtime, data or a power bank in the new gift shop.',
          category: 'News',
          cover: null,
          author: 'The Nine Energy team',
          publishedAt: ago(60 * 24 * 5),
        },
        {
          slug: 'data-plans-explained',
          title: 'Which data plan is right for you?',
          excerpt: 'Daily, weekly or monthly: how to choose and save.',
          category: 'Tips',
          cover: { mobileFallback: '/demo/blog-data.svg', alt: '' },
          author: 'The Nine Energy team',
          publishedAt: ago(60 * 24 * 12),
        },
      ],
    },
    'PUT /account/push-token': null,
    'POST /content/events': null,
    'GET /content/placements': (state.banners && BANNERS()) || {
      version: 1,
      popups: [],
      hero: {},
      inline: {},
      marquee: [],
      announcements: [],
    },
    ...state.routes,
  };
}

/** Install a fetch that answers from `routes(state)`. Patterns use `:ref` for one path segment. */
export function installMockFetch(state) {
  window.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const path = u.pathname.replace(/^\/api\/v1/, '');
    const method = init.method || 'GET';
    const table = routes(state);
    let handler = table[`${method} ${path}`];
    let param;
    if (handler === undefined) {
      for (const [k, v] of Object.entries(table)) {
        const [m, p] = k.split(' ');
        if (m !== method || !p.includes(':')) continue;
        const re = new RegExp(`^${p.replace(/:[a-z]+/g, '([^/]+)')}$`);
        const hit = path.match(re);
        if (hit) {
          handler = v;
          param = decodeURIComponent(hit[1]);
          break;
        }
      }
    }
    await new Promise((r) => setTimeout(r, 30));
    if (handler === undefined)
      return new Response(
        JSON.stringify({ error: { code: 'NOT_FOUND', message: `${method} ${path}` } }),
        { status: 404 },
      );
    const body = init.body ? JSON.parse(init.body) : {};
    const out = typeof handler === 'function' ? handler(body, param, u.searchParams) : handler;
    return new Response(JSON.stringify(out), {
      status: method === 'POST' && path === '/support/tickets' ? 201 : 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
}
