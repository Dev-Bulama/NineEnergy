import http from 'node:http';
import express from 'express';

/**
 * Mock VTpass API for tests and the e2e server. Mirrors the documented SANDBOX behaviour
 * (https://vtpass.com/documentation/): fixed test numbers for success / pending /
 * unexpected / no response / timeout; any other number fails. Test fixtures only; this is
 * never used outside tests.
 */
export const MOCK_KEYS = {
  apiKey: 'vt_api_mock_key_0001',
  publicKey: 'PK_mock_public_0002',
  secretKey: 'SK_mock_secret_0003',
};

export const SANDBOX = {
  success: ['08011111111', '1111111111111', '1010101010101', '1212121212', '0123456789'],
  pending: '201000000000',
  unexpected: '500000000000',
  noResponse: '400000000000',
  timeout: '300000000000',
};

const CATALOGUE = {
  categories: [
    { identifier: 'airtime', name: 'Airtime Recharge' },
    { identifier: 'data', name: 'Data Services' },
    { identifier: 'tv-subscription', name: 'TV Subscription' },
    { identifier: 'electricity-bill', name: 'Electricity Bill' },
    { identifier: 'education', name: 'Education' },
    { identifier: 'insurance', name: 'Insurance' },
  ],
  services: {
    airtime: [
      {
        serviceID: 'mtn',
        name: 'MTN Airtime VTU',
        minimium_amount: '50',
        maximum_amount: '50000',
        convinience_fee: '0 %',
        product_type: 'flexible',
        image: null,
      },
      {
        serviceID: 'airtel',
        name: 'Airtel Airtime VTU',
        minimium_amount: '50',
        maximum_amount: '50000',
        convinience_fee: '0 %',
        product_type: 'flexible',
        image: null,
      },
      {
        serviceID: 'glo',
        name: 'GLO Airtime VTU',
        minimium_amount: '50',
        maximum_amount: '50000',
        convinience_fee: '0 %',
        product_type: 'flexible',
        image: null,
      },
      {
        serviceID: 'etisalat',
        name: '9mobile Airtime VTU',
        minimium_amount: '50',
        maximum_amount: '50000',
        convinience_fee: '0 %',
        product_type: 'flexible',
        image: null,
      },
    ],
    data: [
      {
        serviceID: 'mtn-data',
        name: 'MTN Data',
        minimium_amount: '1',
        maximum_amount: '1000000',
        convinience_fee: '0 %',
        product_type: 'fix',
        image: null,
      },
      {
        serviceID: 'airtel-data',
        name: 'Airtel Data',
        minimium_amount: '1',
        maximum_amount: '1000000',
        convinience_fee: '0 %',
        product_type: 'fix',
        image: null,
      },
    ],
    'tv-subscription': [
      {
        serviceID: 'dstv',
        name: 'DSTV Subscription',
        minimium_amount: '1',
        maximum_amount: '1000000',
        convinience_fee: '0 %',
        product_type: 'fix',
        image: null,
      },
      {
        serviceID: 'gotv',
        name: 'Gotv Payment',
        minimium_amount: '1',
        maximum_amount: '1000000',
        convinience_fee: '0 %',
        product_type: 'fix',
        image: null,
      },
    ],
    'electricity-bill': [
      {
        serviceID: 'ikeja-electric',
        name: 'Ikeja Electric Payment - IKEDC',
        minimium_amount: '500',
        maximum_amount: '1000000',
        convinience_fee: '0 %',
        product_type: 'flexible',
        image: null,
      },
      {
        serviceID: 'eko-electric',
        name: 'Eko Electric Payment - EKEDC',
        minimium_amount: '500',
        maximum_amount: '1000000',
        convinience_fee: '0 %',
        product_type: 'flexible',
        image: null,
      },
      {
        serviceID: 'abuja-electric',
        name: 'Abuja Electricity Distribution Company- AEDC',
        minimium_amount: '500',
        maximum_amount: '1000000',
        convinience_fee: '0 %',
        product_type: 'flexible',
        image: null,
      },
    ],
    education: [
      {
        serviceID: 'waec',
        name: 'WAEC Result Checker PIN',
        minimium_amount: '1',
        maximum_amount: '100000',
        convinience_fee: '0 %',
        product_type: 'fix',
        image: null,
      },
    ],
    insurance: [
      {
        serviceID: 'ui-insure',
        name: 'Third Party Motor Insurance - Universal Insurance',
        minimium_amount: '1',
        maximum_amount: '100000',
        convinience_fee: '0 %',
        product_type: 'fix',
        image: null,
      },
    ],
  },
  variations: {
    'mtn-data': [
      {
        variation_code: 'mtn-10mb-100',
        name: 'N100 100MB - 24 hrs',
        variation_amount: '100.00',
        fixedPrice: 'Yes',
      },
      {
        variation_code: 'mtn-50mb-200',
        name: 'N200 200MB - 2 days',
        variation_amount: '200.00',
        fixedPrice: 'Yes',
      },
      {
        variation_code: 'mtn-1gb-1000',
        name: 'N1000 1.5GB - 30 days',
        variation_amount: '1000.00',
        fixedPrice: 'Yes',
      },
    ],
    'airtel-data': [
      {
        variation_code: 'airt-100',
        name: 'Airtel Data 100 Naira - 75MB - 1Day',
        variation_amount: '99.00',
        fixedPrice: 'Yes',
      },
      {
        variation_code: 'airt-1000',
        name: 'Airtel Data 1000 Naira - 1.5GB - 30 Days',
        variation_amount: '999.00',
        fixedPrice: 'Yes',
      },
    ],
    dstv: [
      {
        variation_code: 'dstv-padi',
        name: 'DStv Padi N1,850',
        variation_amount: '1850.00',
        fixedPrice: 'Yes',
      },
      {
        variation_code: 'dstv-yanga',
        name: 'DStv Yanga N2,565',
        variation_amount: '2565.00',
        fixedPrice: 'Yes',
      },
      {
        variation_code: 'dstv-compact',
        name: 'DStv Compact N7,900',
        variation_amount: '7900.00',
        fixedPrice: 'Yes',
      },
    ],
    gotv: [
      {
        variation_code: 'gotv-smallie',
        name: 'GOtv Smallie N1,575',
        variation_amount: '1575.00',
        fixedPrice: 'Yes',
      },
      {
        variation_code: 'gotv-max',
        name: 'GOtv Max N7,200',
        variation_amount: '7200.00',
        fixedPrice: 'Yes',
      },
    ],
    'ikeja-electric': [
      { variation_code: 'prepaid', name: 'Prepaid', variation_amount: '0', fixedPrice: 'No' },
      { variation_code: 'postpaid', name: 'Postpaid', variation_amount: '0', fixedPrice: 'No' },
    ],
    'eko-electric': [
      { variation_code: 'prepaid', name: 'Prepaid', variation_amount: '0', fixedPrice: 'No' },
      { variation_code: 'postpaid', name: 'Postpaid', variation_amount: '0', fixedPrice: 'No' },
    ],
    'abuja-electric': [],
    waec: [
      {
        variation_code: 'waecdirect',
        name: 'WAEC Result Checker PIN',
        variation_amount: '900.00',
        fixedPrice: 'Yes',
      },
    ],
    'ui-insure': [
      { variation_code: '1', name: 'Private', variation_amount: '3000.00', fixedPrice: 'Yes' },
    ],
  },
};

const COMMISSION = {
  airtime: 0.03,
  data: 0.03,
  'tv-subscription': 0.015,
  'electricity-bill': 0.008,
  education: 0.0,
};

export async function startMockVtpass({ port = 0, webhookUrl = null, balance = 1_000_000 } = {}) {
  const app = express();
  app.use(express.json());
  const state = {
    balance,
    txns: new Map(),
    calls: [],
    webhookUrl,
    catalogue: structuredClone(CATALOGUE),
  };
  const categoryOf = (serviceID) =>
    Object.entries(state.catalogue.services).find(([, l]) =>
      l.some((s) => s.serviceID === serviceID),
    )?.[0];

  app.use((req, res, next) => {
    state.calls.push({ method: req.method, path: req.path, body: req.body });
    if (req.path.startsWith('/_mock')) return next();
    const ok =
      req.get('api-key') === MOCK_KEYS.apiKey &&
      (req.method === 'GET'
        ? req.get('public-key') === MOCK_KEYS.publicKey
        : req.get('secret-key') === MOCK_KEYS.secretKey);
    if (!ok)
      return res.status(401).json({ code: '087', response_description: 'INVALID CREDENTIALS' });
    next();
  });

  const list = (content) => ({ response_description: '000', content });
  app.get('/api/balance', (_req, res) =>
    res.json({ code: 1, contents: { balance: state.balance } }),
  );
  app.get('/api/service-categories', (_req, res) => res.json(list(state.catalogue.categories)));
  app.get('/api/services', (req, res) =>
    res.json(list(state.catalogue.services[req.query.identifier] || [])),
  );
  app.get('/api/service-variations', (req, res) => {
    const v = state.catalogue.variations[req.query.serviceID];
    if (!v)
      return res.json({
        response_description: '012',
        content: { errors: 'PRODUCT DOES NOT EXIST' },
      });
    res.json(
      list({
        ServiceName: req.query.serviceID,
        serviceID: req.query.serviceID,
        convinience_fee: '0 %',
        variations: v,
      }),
    );
  });

  app.post('/api/merchant-verify', (req, res) => {
    const { billersCode, serviceID, type } = req.body;
    const cat = categoryOf(serviceID);
    const good =
      cat === 'electricity-bill'
        ? [
            '1111111111111',
            '1010101010101',
            SANDBOX.pending,
            SANDBOX.timeout,
            SANDBOX.unexpected,
            SANDBOX.noResponse,
            '1234567890123',
          ]
        : ['1212121212', '0123456789', '1234567890'];
    if (!good.includes(String(billersCode)))
      return res.json({
        code: '000',
        content: {
          error: 'This meter/smartcard number is invalid. Please check and try again.',
          WrongBillersCode: true,
        },
      });
    if (cat === 'electricity-bill') {
      return res.json({
        code: '000',
        content: {
          Customer_Name: 'TEST METER CUSTOMER',
          Address: '12 Allen Avenue, Ikeja',
          Meter_Number: billersCode,
          Customer_Arrears: '0',
          Minimum_Amount: 500,
          Min_Purchase_Amount: 500,
          Meter_Type: String(type || 'prepaid').toUpperCase(),
          WrongBillersCode: false,
          commission_details: { amount: null, rate: '0.80', rate_type: 'percent' },
        },
      });
    }
    return res.json({
      code: '000',
      content: {
        Customer_Name: 'TEST DECODER',
        Status: 'ACTIVE',
        Due_Date: '2027-01-06T00:00:00',
        Customer_Number: '8061522780',
        Current_Bouquet: 'DStv Padi',
        Renewal_Amount: 1850,
        Customer_Type: 'DSTV',
      },
    });
  });

  const response = (t) => {
    const base = {
      code: t.status === 'reversed' ? '040' : '000',
      content: {
        transactions: {
          status: t.status,
          product_name: t.productName,
          unique_element: t.billersCode,
          unit_price: t.amount,
          quantity: t.quantity,
          channel: 'api',
          commission: t.commission,
          total_amount: Math.round((t.amount - t.commission) * 100) / 100,
          type: t.category,
          amount: t.amount,
          platform: 'api',
          method: 'wallet',
          transactionId: t.transactionId,
          commission_details: {
            amount: t.commission,
            rate: '3.00',
            rate_type: 'percent',
            computation_type: 'default',
          },
        },
      },
      response_description:
        t.status === 'delivered'
          ? 'TRANSACTION SUCCESSFUL'
          : t.status === 'reversed'
            ? 'TRANSACTION REVERSAL TO WALLET'
            : t.status === 'failed'
              ? 'TRANSACTION FAILED'
              : 'TRANSACTION PROCESSING',
      requestId: t.requestId,
      amount: t.amount,
      transaction_date: t.date,
      purchased_code: '',
    };
    if (
      t.status === 'delivered' &&
      t.category === 'electricity-bill' &&
      t.variation === 'prepaid'
    ) {
      Object.assign(base, {
        purchased_code: `Token : ${t.token}`,
        mainToken: t.token,
        mainTokenUnits: 42.5,
        mainsTokenAmount: t.amount * 0.93,
        mainTokenTax: t.amount * 0.07,
        customerName: 'TEST METER CUSTOMER',
        customerAddress: '12 Allen Avenue, Ikeja',
        exchangeReference: `EXR${t.transactionId.slice(-8)}`,
      });
    }
    if (t.status === 'delivered' && t.category === 'education') {
      base.cards = Array.from({ length: t.quantity }, (_, i) => ({
        Serial: `WRN12345679${i}`,
        Pin: `09876543211${i}`,
      }));
      base.purchased_code = base.cards
        .map((c) => `Serial No:${c.Serial}, pin: ${c.Pin}`)
        .join(' || ');
    }
    if (t.status === 'failed') base.code = '016';
    return base;
  };

  app.post('/api/pay', async (req, res) => {
    const {
      request_id: requestId,
      serviceID,
      billersCode,
      variation_code: variation,
      amount,
      quantity = 1,
    } = req.body;
    if (!/^\d{12}/.test(String(requestId || '')))
      return res.json({
        code: '085',
        response_description: 'IMPROPER REQUEST ID: DOES NOT CONTAIN DATE',
      });
    if (state.txns.has(requestId))
      return res.json({ code: '014', response_description: 'REQUEST ID ALREADY EXIST' });
    const category = categoryOf(serviceID);
    if (!category) return res.json({ code: '012', response_description: 'PRODUCT DOES NOT EXIST' });
    const fixed = (state.catalogue.variations[serviceID] || []).find(
      (v) => v.variation_code === variation && v.fixedPrice === 'Yes',
    );
    const naira =
      fixed && !amount ? Number(fixed.variation_amount) * Number(quantity) : Number(amount);
    const code = String(billersCode);
    const t = {
      requestId,
      serviceID,
      category,
      variation,
      billersCode: code,
      amount: naira,
      quantity: Number(quantity),
      commission: Math.round(naira * (COMMISSION[category] ?? 0.01) * 100) / 100,
      productName: (state.catalogue.services[category] || []).find((s) => s.serviceID === serviceID)
        ?.name,
      transactionId: `${Date.now()}${Math.floor(Math.random() * 1e6)}`,
      token: Array.from(
        { length: 20 },
        (_, i) => (i ? 0 : 1) + Math.floor(Math.random() * (i ? 10 : 9)),
      ).join(''),
      date: new Date().toISOString(),
      status: 'failed',
    };
    if (SANDBOX.success.includes(code)) t.status = 'delivered';
    else if (code === SANDBOX.pending) t.status = 'pending';
    else if (code === SANDBOX.timeout) t.status = 'delivered';
    else if (code === SANDBOX.unexpected) t.status = 'pending';
    else if (code === SANDBOX.noResponse) t.status = 'delivered';
    if (t.status !== 'failed') state.txns.set(requestId, t);
    if (t.status === 'delivered') state.balance -= t.amount - t.commission;

    if (code === SANDBOX.noResponse) return req.socket.destroy();
    if (code === SANDBOX.timeout) {
      await new Promise((r) => setTimeout(r, 3_000));
      if (!res.headersSent && !req.socket.destroyed) res.json(response(t));
      return undefined;
    }
    if (code === SANDBOX.unexpected)
      return res.status(500).type('html').send('<html><body>Server Error</body></html>');
    return res.json(response(t));
  });

  app.post('/api/requery', (req, res) => {
    const t = state.txns.get(req.body.request_id);
    if (!t) return res.json({ code: '015', response_description: 'INVALID REQUEST ID' });
    res.json(response(t));
  });

  // ── test controls ──
  app.post('/_mock/settle/:requestId', async (req, res) => {
    const t = state.txns.get(req.params.requestId);
    if (!t) return res.status(404).json({ error: 'unknown' });
    t.status = req.body.status || 'delivered';
    if (req.body.webhook && state.webhookUrl) {
      await fetch(state.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'transaction-update', data: response(t) }),
      }).catch(() => null);
    }
    res.json(response(t));
  });
  app.post('/_mock/variation-price', (req, res) => {
    const v = state.catalogue.variations[req.body.serviceID]?.find(
      (x) => x.variation_code === req.body.code,
    );
    if (v) v.variation_amount = String(req.body.amount);
    res.json({ ok: Boolean(v) });
  });
  app.post('/_mock/add-service', (req, res) => {
    state.catalogue.services[req.body.category].push(req.body.service);
    state.catalogue.variations[req.body.service.serviceID] = req.body.variations || [];
    res.json({ ok: true });
  });
  app.post('/_mock/remove-service', (req, res) => {
    for (const k of Object.keys(state.catalogue.services))
      state.catalogue.services[k] = state.catalogue.services[k].filter(
        (s) => s.serviceID !== req.body.serviceID,
      );
    res.json({ ok: true });
  });
  /** A transaction that exists only on VTpass (e.g. bought on the VTpass dashboard). */
  app.post('/_mock/external', (req, res) => {
    const t = {
      requestId: req.body.requestId,
      serviceID: 'mtn',
      category: 'airtime',
      billersCode: '08011111111',
      amount: 500,
      quantity: 1,
      commission: 15,
      productName: 'MTN Airtime VTU',
      transactionId: `${Date.now()}9`,
      date: new Date().toISOString(),
      status: 'delivered',
    };
    state.txns.set(t.requestId, t);
    res.json(response(t));
  });

  const server = http.createServer(app);
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    url,
    apiUrl: `${url}/api/`,
    state,
    setWebhookUrl: (u) => (state.webhookUrl = u),
    close: () =>
      new Promise((r) => {
        server.closeAllConnections?.();
        server.close(r);
      }),
  };
}
