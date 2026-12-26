/**
 * How each VTpass category becomes a purchase form. Imported services get these fields as
 * `service_fields` rows; admins can edit them later, and any new VTpass service in a known
 * category works with no new UI code.
 */

const phone = (label = 'Phone number', help) => ({
  key: 'phone',
  label,
  type: 'phone',
  required: true,
  placeholder: '0801 234 5678',
  help,
});
const amount = { key: 'amount', label: 'Amount', type: 'amount', required: true };
const variation = (label) => ({ key: 'variation', label, type: 'variation', required: true });

export const CATEGORY_DEFAULTS = {
  airtime: {
    name: 'Airtime',
    icon: 'smartphone',
    sort: 1,
    fields: [{ ...phone(), key: 'beneficiary' }, amount],
  },
  data: {
    name: 'Data',
    icon: 'wifi',
    sort: 2,
    fields: [{ ...phone(), key: 'beneficiary' }, variation('Data plan')],
  },
  'electricity-bill': {
    name: 'Electricity',
    icon: 'zap',
    sort: 3,
    verify: 'meter',
    fields: [
      variation('Meter type'),
      {
        key: 'beneficiary',
        label: 'Meter number',
        type: 'meter',
        required: true,
        placeholder: 'e.g. 45012345678',
        validation: { pattern: '^\\d{6,13}$' },
      },
      amount,
      phone('Phone number', 'We’ll send your token here too.'),
    ],
  },
  'tv-subscription': {
    name: 'Cable TV',
    icon: 'tv',
    sort: 4,
    verify: 'smartcard',
    fields: [
      {
        key: 'beneficiary',
        label: 'Smartcard / IUC number',
        type: 'smartcard',
        required: true,
        validation: { pattern: '^\\d{6,12}$' },
      },
      {
        key: 'subscription_type',
        label: 'What do you want to do?',
        type: 'select',
        required: true,
        options: [
          { value: 'renew', label: 'Renew current bouquet' },
          { value: 'change', label: 'Change bouquet' },
        ],
      },
      { ...variation('Bouquet'), required: false },
      phone(),
    ],
  },
  education: {
    name: 'Exam PINs',
    icon: 'graduation-cap',
    sort: 5,
    fields: [
      variation('Product'),
      {
        key: 'quantity',
        label: 'Quantity',
        type: 'quantity',
        required: true,
        validation: { min: 1, max: 10 },
      },
      { ...phone(), key: 'beneficiary' },
    ],
  },
  insurance: { name: 'Insurance', icon: 'shield', sort: 6, fields: null }, // needs extra fields: configure before enabling
  'other-services': { name: 'Other services', icon: 'grid', sort: 7, fields: null },
};

/** Per-service exceptions. */
export const SERVICE_OVERRIDES = {
  showmax: { verify: 'none', fields: [{ ...phone(), key: 'beneficiary' }, variation('Plan')] },
  jamb: {
    verify: 'profile',
    fields: [
      variation('PIN type'),
      {
        key: 'beneficiary',
        label: 'JAMB profile ID',
        type: 'text',
        required: true,
        validation: { pattern: '^\\d{10}$' },
      },
      phone(),
    ],
  },
  'smile-direct': {
    fields: [
      { key: 'beneficiary', label: 'Smile account / phone', type: 'text', required: true },
      variation('Plan'),
      phone(),
    ],
  },
  spectranet: {
    fields: [
      { key: 'beneficiary', label: 'Spectranet account / phone', type: 'text', required: true },
      variation('Plan'),
      phone(),
    ],
  },
};

const SHORT = {
  mtn: 'MTN',
  airtel: 'Airtel',
  glo: 'Glo',
  etisalat: '9mobile',
  '9mobile': '9mobile',
  'ikeja-electric': 'Ikeja Electric (IKEDC)',
  'eko-electric': 'Eko Electric (EKEDC)',
  'abuja-electric': 'Abuja Electric (AEDC)',
  'kano-electric': 'Kano Electric (KEDCO)',
  'portharcourt-electric': 'Port Harcourt Electric (PHED)',
  'jos-electric': 'Jos Electric (JED)',
  'ibadan-electric': 'Ibadan Electric (IBEDC)',
  'kaduna-electric': 'Kaduna Electric (KAEDCO)',
  'enugu-electric': 'Enugu Electric (EEDC)',
  'benin-electric': 'Benin Electric (BEDC)',
  'yola-electric': 'Yola Electric (YEDC)',
  'aba-electric': 'Aba Power (ABA)',
  dstv: 'DStv',
  gotv: 'GOtv',
  startimes: 'StarTimes',
  showmax: 'Showmax',
  waec: 'WAEC Result Checker PIN',
  'waec-registration': 'WAEC Registration PIN',
  jamb: 'JAMB PIN',
};

export function shortName(code, name) {
  const base = code.replace(/-data$|-sme-data$/, '');
  return SHORT[code] || SHORT[base] || name;
}

/** Fields + verify mode for a service in a category (null fields = needs configuration). */
export function fieldsFor(categorySlug, code) {
  const cat = CATEGORY_DEFAULTS[categorySlug] || { fields: null };
  const o = SERVICE_OVERRIDES[code] || {};
  return { verify: o.verify ?? cat.verify ?? 'none', fields: o.fields ?? cat.fields };
}
