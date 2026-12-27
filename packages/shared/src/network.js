/**
 * Guess a Nigerian number's network from its prefix (the first four digits, 0803…).
 * Numbers can be ported to another network, so this is a guess the customer can override.
 */
export const NETWORKS = {
  mtn: { name: 'MTN' },
  airtel: { name: 'Airtel' },
  glo: { name: 'Glo' },
  '9mobile': { name: '9mobile' },
};

const PREFIXES = {
  mtn: [
    '0703',
    '0704',
    '0706',
    '0707',
    '0803',
    '0806',
    '0810',
    '0813',
    '0814',
    '0816',
    '0903',
    '0906',
    '0913',
    '0916',
  ],
  airtel: ['0701', '0708', '0802', '0808', '0812', '0901', '0902', '0904', '0907', '0911', '0912'],
  glo: ['0705', '0805', '0807', '0811', '0815', '0905', '0915'],
  '9mobile': ['0809', '0817', '0818', '0908', '0909'],
};
const BY_PREFIX = new Map(
  Object.entries(PREFIXES).flatMap(([network, list]) => list.map((p) => [p, network])),
);

/** '+234 803…', '234803…', '0803…' or '803…' → '0803…' (digits only), or '' when it isn't a Nigerian number. */
function localDigits(input) {
  let d = String(input ?? '').replace(/[\s\-().]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  if (!/^\d*$/.test(d)) return '';
  if (d.startsWith('234')) d = `0${d.slice(3)}`;
  else if (/^[789]/.test(d)) d = `0${d}`;
  return d.startsWith('0') ? d : '';
}

/**
 * @returns {{ network: 'mtn'|'airtel'|'glo'|'9mobile', name: string, complete: boolean } | null}
 *   null until four digits are typed or when the prefix is unknown. complete: all 11 digits typed.
 */
export function detectNetwork(input) {
  const d = localDigits(input);
  if (d.length < 4) return null;
  const network = BY_PREFIX.get(d.slice(0, 4));
  if (!network) return null;
  return { network, name: NETWORKS[network].name, complete: d.length === 11 };
}

/** True once enough digits are typed to judge the prefix (so "unknown" can be shown). */
export function prefixTyped(input) {
  return localDigits(input).length >= 4;
}

/** Which network a VTpass service is for: 'mtn', 'mtn-data', 'glo-sme-data', 'etisalat-data'… */
export function serviceNetwork(code) {
  const c = String(code || '').toLowerCase();
  if (c.startsWith('mtn')) return 'mtn';
  if (c.startsWith('airtel')) return 'airtel';
  if (c.startsWith('glo')) return 'glo';
  if (c.startsWith('etisalat') || c.startsWith('9mobile')) return '9mobile';
  return null;
}

/** The service in a category for that network; the plainest one (mtn-data over mtn-sme-data). */
export function serviceForNetwork(services, network) {
  return (
    (services || [])
      .filter((s) => serviceNetwork(s.code) === network)
      .sort((a, b) => a.code.length - b.code.length)[0] || null
  );
}
