/**
 * Turn a website path (the `link` on notifications, later push messages and deep links)
 * into an app screen. Returns null for pages the app doesn't have; callers open those on
 * the website.
 */
export function routeForLink(link) {
  if (!link || typeof link !== 'string') return null;
  const path = link.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  const m = (re) => path.match(re);
  let x;
  if ((x = m(/^\/app\/transactions\/([A-Za-z0-9_-]{1,40})$/)))
    return { screen: 'Transaction', params: { reference: x[1] } };
  if ((x = m(/^\/app\/support\/([A-Za-z0-9_-]{1,20})$/)))
    return { screen: 'Ticket', params: { reference: x[1] } };
  if ((x = m(/^\/app\/buy\/([a-z0-9-]{1,60})$/))) {
    const service = /[?&]service=([a-z0-9-]{1,60})/.exec(link)?.[1];
    return { screen: 'Buy', params: { category: x[1], ...(service && { service }) } };
  }
  if ((x = m(/^\/app\/soon\/(gas|oil)$/))) return { screen: 'ComingSoon', params: { slug: x[1] } };
  const fixed = {
    '/app': { screen: 'Tabs', params: { screen: 'Home' } },
    '/app/transactions': { screen: 'Tabs', params: { screen: 'Transactions' } },
    '/app/support': { screen: 'Tabs', params: { screen: 'Support' } },
    '/app/wallet': { screen: 'Wallet' },
    '/app/services': { screen: 'Services' },
    '/app/notifications': { screen: 'Notifications' },
    '/app/referrals': { screen: 'Referrals' },
    '/app/marketer': { screen: 'Marketer' },
    '/app/gift-shop': { screen: 'GiftShop' },
    '/app/withdraw': { screen: 'Withdraw' },
    '/app/stars': { screen: 'GoldStars' },
    '/app/settings/profile': { screen: 'Profile' },
    '/app/settings/security': { screen: 'Security' },
    // Verification was removed; old links open the profile.
    '/app/settings/verification': { screen: 'Profile' },
    '/app/settings/kyc': { screen: 'Profile' },
    '/app/settings/beneficiaries': { screen: 'Beneficiaries' },
    '/app/scheduled': { screen: 'Scheduled' },
  };
  return fixed[path] || null;
}
