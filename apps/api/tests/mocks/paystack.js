/**
 * A small fake Paystack for tests and local e2e — never used in production.
 * Implements the endpoints we call plus a hosted-checkout page that, like the real one,
 * fires a signed `charge.success` webhook and redirects to the callback URL.
 */
import crypto from 'node:crypto';
import express from 'express';

export async function startMockPaystack({
  port = 0,
  secretKey = 'sk_test_mock',
  webhookUrl = null,
} = {}) {
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));
  const txs = new Map();
  const customers = new Map();
  let base = '';
  let seq = 1000;

  const auth = (req, res, next) =>
    req.get('authorization') === `Bearer ${secretKey}`
      ? next()
      : res.status(401).json({ status: false, message: 'Invalid key' });

  const sign = (body) => crypto.createHmac('sha512', secretKey).update(body).digest('hex');
  async function sendWebhook(event, data) {
    if (!webhookUrl) return null;
    const body = JSON.stringify({ event, data });
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-paystack-signature': sign(body) },
      body,
    });
    return res.status;
  }
  const txData = (t) => ({
    id: t.id,
    reference: t.reference,
    amount: t.amount,
    currency: 'NGN',
    status: t.status,
    channel: t.channel || 'card',
    gateway_response:
      t.status === 'success'
        ? 'Successful'
        : t.status === 'abandoned'
          ? 'The transaction was not completed'
          : 'Pending',
    paid_at: t.paid_at || null,
    customer: { email: t.email, customer_code: t.customer_code || null },
    authorization: { channel: t.channel || 'card' },
    metadata: t.metadata,
  });

  app.post('/transaction/initialize', auth, (req, res) => {
    const { reference, amount, email, callback_url: callbackUrl, metadata, currency } = req.body;
    if (!reference || !Number.isInteger(amount) || amount < 100 || currency !== 'NGN')
      return res.status(400).json({ status: false, message: 'Invalid params' });
    if (txs.has(reference))
      return res.status(400).json({ status: false, message: 'Duplicate Transaction Reference' });
    txs.set(reference, {
      id: ++seq,
      reference,
      amount,
      email,
      callbackUrl,
      metadata,
      status: 'ongoing',
    });
    res.json({
      status: true,
      message: 'Authorization URL created',
      data: {
        authorization_url: `${base}/checkout/${reference}`,
        access_code: `AC_${seq}`,
        reference,
      },
    });
  });

  app.get('/balance', auth, (_req, res) =>
    res.json({ status: true, data: [{ currency: 'NGN', balance: 12_345_600 }] }),
  );
  app.get('/transaction/verify/:reference', auth, (req, res) => {
    const t = txs.get(req.params.reference);
    if (!t)
      return res.status(400).json({ status: false, message: 'Transaction reference not found' });
    res.json({ status: true, message: 'Verification successful', data: txData(t) });
  });

  app.post('/customer', auth, (req, res) => {
    const code = `CUS_${crypto.randomBytes(5).toString('hex')}`;
    customers.set(code, req.body);
    res.json({ status: true, data: { customer_code: code, id: ++seq, email: req.body.email } });
  });

  app.post('/dedicated_account', auth, (req, res) => {
    const c = customers.get(req.body.customer);
    if (!c) return res.status(400).json({ status: false, message: 'Customer not found' });
    const number = `9${String(crypto.randomInt(0, 1e9)).padStart(9, '0')}`;
    res.json({
      status: true,
      data: {
        id: ++seq,
        account_number: number,
        account_name: `NINE ENERGY/${c.first_name} ${c.last_name}`.toUpperCase(),
        bank:
          req.body.preferred_bank === 'test-bank'
            ? { name: 'Test Bank', slug: 'test-bank' }
            : { name: 'Wema Bank', slug: 'wema-bank' },
        customer: { customer_code: req.body.customer },
      },
    });
  });

  // Hosted checkout (what the customer sees after initialize)
  app.get('/checkout/:reference', (req, res) => {
    const t = txs.get(req.params.reference);
    if (!t) return res.status(404).send('Unknown transaction');
    const naira = (t.amount / 100).toLocaleString('en-NG', { minimumFractionDigits: 2 });
    res.type('html')
      .send(`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mock Paystack checkout</title>
<style>body{font-family:system-ui,sans-serif;background:#f4f6f8;display:grid;place-items:center;min-height:100vh;margin:0}main{background:#fff;padding:32px;border-radius:12px;box-shadow:0 2px 12px #0001;width:min(92vw,380px)}button{width:100%;padding:14px;border:0;border-radius:8px;font-size:16px;margin-top:12px;cursor:pointer}.pay{background:#0ba4db;color:#fff}.cancel{background:#eee}</style></head>
<body><main><p style="color:#666;margin:0">TEST MODE · ${t.email}</p><h1 style="font-size:22px">Pay NGN ${naira}</h1>
<form method="post" action="/checkout/${t.reference}/pay"><button class="pay" type="submit">Pay NGN ${naira}</button></form>
<form method="post" action="/checkout/${t.reference}/cancel"><button class="cancel" type="submit">Cancel payment</button></form></main></body></html>`);
  });

  app.post('/checkout/:reference/pay', async (req, res) => {
    const t = txs.get(req.params.reference);
    if (!t) return res.status(404).end();
    Object.assign(t, { status: 'success', paid_at: new Date().toISOString(), channel: 'card' });
    await sendWebhook('charge.success', txData(t)).catch(() => null);
    res.redirect(303, `${t.callbackUrl}?trxref=${t.reference}&reference=${t.reference}`);
  });

  app.post('/checkout/:reference/cancel', (req, res) => {
    const t = txs.get(req.params.reference);
    if (!t) return res.status(404).end();
    t.status = 'abandoned';
    res.redirect(303, `${t.callbackUrl}?trxref=${t.reference}&reference=${t.reference}`);
  });

  // Withdrawals: banks, account names and transfers. Account numbers ending 0000 don't
  // exist; 9999 make the transfer fail (webhook transfer.failed); 8888 ask for an OTP.
  const BANKS = [
    { name: 'Access Bank', code: '044', active: true },
    { name: 'Guaranty Trust Bank', code: '058', active: true },
    { name: 'Opay', code: '999992', active: true },
    { name: 'Zenith Bank', code: '057', active: true },
  ];
  const recipients = new Map();
  const transfers = new Map();
  app.get('/bank', auth, (_req, res) => res.json({ status: true, data: BANKS }));
  app.get('/bank/resolve', auth, (req, res) => {
    const { account_number: acct, bank_code: code } = req.query;
    if (!/^\d{10}$/.test(acct) || acct.endsWith('0000') || !BANKS.some((b) => b.code === code))
      return res.status(422).json({ status: false, message: 'Could not resolve account name' });
    res.json({ status: true, data: { account_number: acct, account_name: 'ADA OBI TEST' } });
  });
  app.post('/transferrecipient', auth, (req, res) => {
    const code = `RCP_${++seq}`;
    recipients.set(code, req.body);
    res.json({ status: true, data: { recipient_code: code, active: true } });
  });
  app.post('/transfer', auth, async (req, res) => {
    const r = recipients.get(req.body.recipient);
    if (!r) return res.status(400).json({ status: false, message: 'Invalid recipient' });
    const t = {
      transfer_code: `TRF_${++seq}`,
      reference: req.body.reference,
      amount: req.body.amount,
      status: r.account_number.endsWith('8888') ? 'otp' : 'pending',
    };
    transfers.set(t.reference, t);
    res.json({ status: true, data: t });
    if (t.status === 'pending')
      setTimeout(() => {
        const failed = r.account_number.endsWith('9999');
        t.status = failed ? 'failed' : 'success';
        sendWebhook(failed ? 'transfer.failed' : 'transfer.success', t).catch(() => {});
      }, 30);
  });

  // Test controls
  app.post('/_mock/transfer', async (req, res) => {
    const { customer_code: customerCode, amount } = req.body;
    const t = {
      id: ++seq,
      reference: `T${seq}${crypto.randomBytes(3).toString('hex')}`,
      amount,
      status: 'success',
      channel: 'dedicated_nuban',
      customer_code: customerCode,
      paid_at: new Date().toISOString(),
      email: customers.get(customerCode)?.email,
    };
    txs.set(t.reference, t);
    const status = await sendWebhook('charge.success', txData(t));
    res.json({ reference: t.reference, webhookStatus: status });
  });
  app.post('/_mock/pay/:reference', (req, res) => {
    const t = txs.get(req.params.reference);
    if (!t) return res.status(404).end();
    Object.assign(t, {
      status: req.body.status || 'success',
      paid_at: new Date().toISOString(),
      amount: req.body.amount ?? t.amount,
    });
    res.json(txData(t));
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(port, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${server.address().port}`;
  return {
    url: base,
    secretKey,
    sign,
    txData: (ref) => txData(txs.get(ref)),
    transfers,
    setWebhookUrl: (u) => (webhookUrl = u),
    close: () => new Promise((r) => server.close(r)),
  };
}
