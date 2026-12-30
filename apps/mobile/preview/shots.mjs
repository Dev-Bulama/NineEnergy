/** Which screens to capture, and how to get each one into the state worth showing. */
const click = (text) => async (page) => page.getByText(text, { exact: true }).first().click();
const label = (l) => async (page) => page.getByLabel(l, { exact: true }).first().click();

export const SHOTS = [
  { name: '70-gift-shop', screen: 'GiftShop', wait: 900 },
  { name: '71-whats-new', screen: 'WhatsNew', wait: 900 },
  { name: '72-gold-stars', screen: 'GoldStars', wait: 900 },
  { name: '75-home-gold-stars', wait: 900 },
  { name: '76-home-gold-stars-all-gold', state: { starSteps: 15 }, wait: 900 },
  { name: '73-gold-stars-all-gold', screen: 'GoldStars', state: { starSteps: 15 }, wait: 900 },
  {
    name: '74-settings-gold-stars',
    screen: 'Settings',
    act: async (p) => p.getByText('Gold Stars', { exact: true }).scrollIntoViewIfNeeded(),
  },
  { name: '01-welcome', signedOut: true },
  { name: '02-sign-in', signedOut: true, act: click('I already have an account') },
  { name: '03-sign-up', signedOut: true, act: click('Get started') },
  { name: '10-home', screen: null },
  {
    name: '10a-home-tiles',
    act: async (p) => {
      await p.mouse.move(195, 500);
      await p.mouse.wheel(0, 650);
    },
    wait: 900,
  },
  { name: '11-home-light', theme: 'light' },
  { name: '18-unlock', state: { biometry: 'Fingerprint', appLock: 'locked' }, wait: 900 },
  { name: '18a-unlock-face', state: { biometry: 'FaceID', appLock: 'locked' }, wait: 900 },
  {
    name: '19-settings-fingerprint',
    screen: 'Settings',
    state: { biometry: 'Fingerprint', appLock: 'on' },
  },
  {
    name: '19a-settings-face-id',
    screen: 'Settings',
    state: { biometry: 'FaceID', appLock: 'on' },
  },
  { name: '12-services', screen: 'Services' },
  { name: '13-home-banners', state: { banners: true }, wait: 4000 },
  {
    name: '14-home-banners-scrolled',
    state: { banners: true },
    act: async (p) => {
      await p.mouse.move(195, 500);
      await p.mouse.wheel(0, 700);
    },
    wait: 900,
  },
  { name: '15-popup', state: { banners: true, popup: true }, wait: 900 },
  { name: '16-notifications-prompt', state: { pushPrompt: true } },
  { name: '17-offline', state: { goOffline: true }, wait: 1500 },
  {
    name: '20-buy-airtime',
    screen: 'Buy',
    params: { category: 'airtime', service: 'mtn', beneficiary: '08031234567', amount: 100000 },
  },
  {
    name: '20a-network-detecting',
    screen: 'Buy',
    params: { category: 'airtime' },
    act: async (p) => p.getByTestId('buy-beneficiary').fill('080'),
  },
  {
    name: '20b-network-detected-mtn',
    screen: 'Buy',
    params: { category: 'airtime' },
    act: async (p) => p.getByTestId('buy-beneficiary').fill('0803 123 4567'),
  },
  {
    name: '20c-network-detected-glo',
    screen: 'Buy',
    params: { category: 'data' },
    act: async (p) => p.getByTestId('buy-beneficiary').fill('0805 123 4567'),
  },
  {
    name: '21-buy-data',
    screen: 'Buy',
    params: { category: 'data', service: 'mtn-data', beneficiary: '08031234567' },
    act: async (p) => {
      await p.getByTestId('buy-variation').click();
      await p.waitForTimeout(300);
    },
  },
  {
    name: '22-buy-electricity',
    screen: 'Buy',
    params: {
      category: 'electricity-bill',
      service: 'ikeja-electric',
      beneficiary: '45071234567',
      variation: 'prepaid',
      amount: 500000,
    },
    act: async (p) => {
      await p.getByTestId('buy-continue').click();
      await p.waitForTimeout(500);
    },
  },
  {
    name: '23-pay-with-pin',
    screen: 'Buy',
    params: { category: 'airtime', service: 'mtn', beneficiary: '08031234567', amount: 100000 },
    act: async (p) => {
      await p.getByTestId('buy-continue').click();
      await p.waitForTimeout(400);
      await p.getByTestId('pin-key-2').click();
      await p.getByTestId('pin-key-5').click();
    },
  },
  {
    name: '24-receipt-electricity',
    screen: 'Transaction',
    params: { reference: 'NE-7Q2M4K', fresh: true },
  },
  { name: '25-receipt-pending', screen: 'Transaction', params: { reference: 'NE-9C3T6W' } },
  { name: '26-gas-coming-soon', screen: 'ComingSoon', params: { slug: 'gas' } },
  { name: '30-wallet', screen: 'Wallet' },
  {
    name: '31-wallet-fund-card',
    screen: 'Wallet',
    act: async (p) => {
      await p.getByTestId('fund-amount').fill('5000');
      await p.waitForTimeout(500);
      await p.mouse.wheel(0, 500);
    },
  },
  { name: '32-wallet-funded', screen: 'FundingResult', params: { reference: 'WF-1' } },
  { name: '33-transactions', screen: 'Tabs', params: { screen: 'Transactions' } },
  { name: '34-notifications', screen: 'Notifications' },
  { name: '40-support', screen: 'Tabs', params: { screen: 'Support' } },
  { name: '41-new-ticket', screen: 'NewTicket', params: { transactionReference: 'NE-9C3T6W' } },
  { name: '42-ticket', screen: 'Ticket', params: { reference: 'TK-3081' } },
  { name: '50-settings', screen: 'Tabs', params: { screen: 'Settings' } },
  { name: '51-profile', screen: 'Profile' },
  { name: '52-security', screen: 'Security' },
  { name: '53-pin', screen: 'PinSetup', state: { user: { hasPin: false } } },
  { name: '55-saved-numbers', screen: 'Beneficiaries' },
  { name: '56-auto-top-ups', screen: 'Scheduled' },
  { name: '57-refer', screen: 'Referrals' },
];
export { click, label };
