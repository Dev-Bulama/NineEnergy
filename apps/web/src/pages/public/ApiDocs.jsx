import { Link } from 'react-router-dom';
import { ArrowRight, KeyRound } from 'lucide-react';
import PageHeader from '../../components/public/PageHeader.jsx';
import { Button, Callout } from '../../components/ui/index.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

/**
 * Public reseller API reference. Keep in step with docs/api/reseller.md and
 * apps/api/src/routes/reseller.js.
 */

const BASE = `${typeof window === 'undefined' ? '' : window.location.origin}/api/v1/reseller`;

const SECTIONS = [
  ['access', 'Getting access'],
  ['auth', 'Authentication'],
  ['conventions', 'Money, errors and limits'],
  ['balance', 'Balance'],
  ['services', 'Services and prices'],
  ['verify', 'Verify a customer'],
  ['purchase', 'Buy'],
  ['status', 'Check an order'],
  ['list', 'List orders'],
  ['webhooks', 'Webhooks'],
  ['signatures', 'Checking signatures'],
];

function Code({ children, label }) {
  return (
    <div className="min-w-0">
      {label && (
        <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted">{label}</p>
      )}
      <pre
        tabIndex={0}
        className="overflow-x-auto rounded-input border border-line bg-surface-2 p-4 text-[13px] leading-relaxed"
      >
        <code className="font-mono">{children}</code>
      </pre>
    </div>
  );
}

function Endpoint({ method, path, scope }) {
  return (
    <p className="flex flex-wrap items-center gap-2 font-mono text-sm">
      <span
        className={
          method === 'GET'
            ? 'rounded bg-info/15 px-2 py-0.5 font-semibold text-info'
            : 'rounded bg-primary/15 px-2 py-0.5 font-semibold text-primary'
        }
      >
        {method}
      </span>
      <span className="break-all">/api/v1/reseller{path}</span>
      <span className="rounded-full bg-surface-3 px-2 py-0.5 font-sans text-xs text-muted">
        needs “{scope}”
      </span>
    </p>
  );
}

function Params({ rows }) {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Fields">
      <table className="w-full min-w-[520px] text-left text-sm">
        <thead className="text-muted">
          <tr className="border-b border-line">
            <th scope="col" className="py-2 pr-4 font-medium">
              Field
            </th>
            <th scope="col" className="py-2 pr-4 font-medium">
              Type
            </th>
            <th scope="col" className="py-2 font-medium">
              Description
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map(([name, type, desc]) => (
            <tr key={name}>
              <td className="py-2 pr-4 align-top font-mono">{name}</td>
              <td className="py-2 pr-4 align-top text-muted">{type}</td>
              <td className="py-2 align-top">{desc}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Section({ id, title, children }) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-h`}
      className="scroll-mt-28 space-y-4 border-t border-line pt-10 first:border-0 first:pt-0"
    >
      <h2 id={`${id}-h`} className="font-heading text-2xl font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

const TXN = `{
  "reference": "TXN-20261222-8F3KQ2",
  "clientReference": "order-10045",
  "status": "successful",
  "service": "ikeja-electric",
  "category": "electricity",
  "variation": "prepaid",
  "beneficiary": "1111111111111",
  "phone": "08031234567",
  "quantity": 1,
  "amount": 500000,
  "fee": 0,
  "discount": 2500,
  "total": 497500,
  "customerName": "ADA OBI",
  "units": "32.6 kWh",
  "token": "1234-5678-9012-3456-7890",
  "cards": null,
  "codes": null,
  "message": null,
  "createdAt": "2026-12-22T10:15:03.000Z",
  "completedAt": "2026-12-22T10:15:05.000Z"
}`;

export default function ApiDocs() {
  useDocumentMeta('Reseller API | The Nine Energy');
  return (
    <>
      <PageHeader
        eyebrow="Developers"
        title="Reseller API"
        subtitle="Sell airtime, data, electricity, TV and exam PINs from your own website, app or POS. Orders are paid from your Nine Energy wallet at your agent or reseller price."
      >
        <div className="mt-8 flex flex-wrap gap-3">
          <Button as={Link} to="/app/settings/developers" size="lg" leftIcon={KeyRound}>
            Get API keys
          </Button>
          <Button as="a" href="#purchase" size="lg" variant="secondary" rightIcon={ArrowRight}>
            Jump to “Buy”
          </Button>
        </div>
      </PageHeader>

      <div className="mx-auto grid max-w-[1440px] gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:px-12 xl:px-20">
        <nav aria-label="On this page" className="hidden lg:block">
          <ul className="sticky top-28 space-y-1 text-sm">
            {SECTIONS.map(([id, label]) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  className="block rounded-input px-3 py-1.5 text-muted hover:bg-white/5 hover:text-white"
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0 max-w-3xl space-y-10 text-[15px] leading-relaxed">
          <Section id="access" title="Getting access">
            <ol className="list-decimal space-y-2 pl-5">
              <li>
                <Link to="/signup" className="text-primary underline">
                  Create an account
                </Link>{' '}
                and verify your email and phone number.
              </li>
              <li>
                In <strong>Settings › Developers</strong>, ask to become an agent or reseller. We
                review requests within two working days.
              </li>
              <li>
                Once approved, create an API key there. Choose its permissions (<em>Read</em>,{' '}
                <em>Buy</em>) and, ideally, the IP addresses of your servers.
              </li>
              <li>Fund your wallet. Every order is paid from it.</li>
            </ol>
            <Callout title="Keep keys on your server">
              Never put an API key in a mobile app, browser code or a public repository. Anyone with
              the key can spend your wallet balance. If one leaks, revoke it straight away in
              Settings › Developers.
            </Callout>
          </Section>

          <Section id="auth" title="Authentication">
            <p>
              Send your key in the <code className="font-mono">X-API-Key</code> header with every
              request. Keys look like <code className="font-mono">nk_3f9a1c0b7e2d_…</code> and are
              shown only once, when you create them.
            </p>
            <Code label="Example">{`curl ${BASE}/balance \\
  -H "X-API-Key: nk_3f9a1c0b7e2d_your_secret_part"`}</Code>
            <p>
              Base URL: <code className="break-all font-mono">{BASE}</code>. Requests and responses
              are JSON (send <code className="font-mono">Content-Type: application/json</code>).
            </p>
          </Section>

          <Section id="conventions" title="Money, errors and limits">
            <ul className="list-disc space-y-2 pl-5">
              <li>
                <strong>Amounts are in kobo</strong> (₦1 = 100 kobo), as whole numbers. ₦500 is{' '}
                <code className="font-mono">50000</code>.
              </li>
              <li>Times are ISO 8601 in UTC.</li>
              <li>
                Each key may make a set number of requests a minute (shown in Settings ›
                Developers). Over that you get <code className="font-mono">429</code> with a{' '}
                <code className="font-mono">RateLimit</code> header saying when to retry.
              </li>
            </ul>
            <p>Errors share one shape:</p>
            <Code>{`{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Enter an amount",
    "details": { "fields": { "amount": "Enter an amount" } }
  }
}`}</Code>
            <Params
              rows={[
                ['401 INVALID_API_KEY', 'auth', 'Missing, wrong or revoked key'],
                ['403 IP_NOT_ALLOWED', 'auth', 'The request came from an IP the key doesn’t allow'],
                ['403 SCOPE_REQUIRED', 'auth', 'The key lacks the Read or Buy permission'],
                ['403 RESELLER_ONLY', 'auth', 'The account is no longer an agent or reseller'],
                ['403 API_DISABLED', 'auth', 'The API is paused for everyone (try later)'],
                ['422 VALIDATION_ERROR', 'request', 'A field is wrong; see details.fields'],
                ['409 INSUFFICIENT_FUNDS', 'request', 'Your wallet balance is too low'],
                ['422 DAILY_LIMIT', 'request', 'Your daily spending limit is reached'],
                ['429 RATE_LIMITED', 'request', 'Too many requests; slow down'],
                ['503 MAINTENANCE', 'platform', 'Purchases are paused briefly; retry later'],
              ]}
            />
          </Section>

          <Section id="balance" title="Balance">
            <Endpoint method="GET" path="/balance" scope="Read" />
            <Code label="Response">{`{ "balance": 2500000, "currency": "NGN", "tier": "reseller" }`}</Code>
          </Section>

          <Section id="services" title="Services and prices">
            <Endpoint method="GET" path="/services" scope="Read" />
            <p>
              Everything you can sell right now, grouped by category, with your prices. Each service
              lists the fields a purchase needs (for example a meter number) and, where there are
              plans, its <code className="font-mono">variations</code>. Fixed-price plans carry your{' '}
              <code className="font-mono">price</code>; open-amount services have{' '}
              <code className="font-mono">minAmount</code> and{' '}
              <code className="font-mono">maxAmount</code>.
            </p>
            <Endpoint method="GET" path="/services/{code}" scope="Read" />
            <Code label="Response (trimmed)">{`{
  "service": {
    "code": "mtn-data",
    "name": "MTN Data",
    "category": "data",
    "verify": "none",
    "minAmount": 10000,
    "maxAmount": 0,
    "fields": [{ "key": "beneficiary", "label": "Phone number", "type": "phone", "required": true }],
    "variations": [
      { "code": "mtn-10mb-100", "name": "MTN 100MB - 24 hrs", "fixedPrice": true, "price": 9800 }
    ]
  }
}`}</Code>
          </Section>

          <Section id="verify" title="Verify a customer">
            <Endpoint method="POST" path="/verify" scope="Read" />
            <p>
              Check a meter number or smartcard before you sell, and show your customer the name on
              it. Services whose <code className="font-mono">verify</code> is{' '}
              <code className="font-mono">none</code> don’t need this.
            </p>
            <Params
              rows={[
                ['service', 'string', 'Service code, e.g. ikeja-electric'],
                ['beneficiary', 'string', 'Meter number, smartcard or phone number'],
                ['variation', 'string?', 'e.g. prepaid or postpaid for electricity'],
              ]}
            />
            <Code label="Response">{`{ "verification": { "ok": true, "customerName": "ADA OBI", "address": "12 Allen Ave, Ikeja" } }`}</Code>
          </Section>

          <Section id="purchase" title="Buy">
            <Endpoint method="POST" path="/purchases" scope="Buy" />
            <p>
              Pays from your wallet and sends the order to the provider. Always send your own unique{' '}
              <code className="font-mono">reference</code>: if a request times out, send the same
              body again. You’ll get the first order back (with{' '}
              <code className="font-mono">{'"duplicate": true'}</code>), never a second charge.
            </p>
            <Params
              rows={[
                ['reference', 'string', 'Your unique order ID: 6–64 letters, digits, . _ : -'],
                ['service', 'string', 'Service code'],
                ['beneficiary', 'string', 'Phone, meter or smartcard number'],
                ['variation', 'string?', 'Plan code (required for fixed-price plans)'],
                ['amount', 'integer?', 'In kobo, for open-amount services'],
                ['phone', 'string?', 'Customer phone for tokens and receipts'],
                ['quantity', 'integer?', '1–10, e.g. number of exam PINs'],
                ['subscriptionType', 'string?', 'TV only: renew or change'],
              ]}
            />
            <Code label="Request">{`curl -X POST ${BASE}/purchases \\
  -H "X-API-Key: $NINE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "reference": "order-10045",
    "service": "ikeja-electric",
    "variation": "prepaid",
    "beneficiary": "1111111111111",
    "amount": 500000,
    "phone": "08031234567"
  }'`}</Code>
            <Code label="Response · 201">{`{
  "duplicate": false,
  "balance": 2002500,
  "transaction": ${TXN.replace(/\n/g, '\n  ')}
}`}</Code>
            <p>
              <code className="font-mono">status</code> is{' '}
              <code className="font-mono">successful</code>,{' '}
              <code className="font-mono">processing</code>,{' '}
              <code className="font-mono">pending</code>, <code className="font-mono">failed</code>{' '}
              or <code className="font-mono">reversed</code>. Failed and reversed orders are
              refunded to your wallet automatically. When an order is still open, wait for the
              webhook or check it (below).
            </p>
            <p>
              What your customer receives comes back in <code className="font-mono">token</code>{' '}
              (electricity), <code className="font-mono">cards</code> (exam PINs: serial and pin) or{' '}
              <code className="font-mono">codes</code> (other vouchers).
            </p>
          </Section>

          <Section id="status" title="Check an order">
            <Endpoint method="GET" path="/purchases/{reference}" scope="Read" />
            <p>
              Use your reference or ours. Add <code className="font-mono">?refresh=true</code> to
              ask the provider again when the order is still open (please don’t do this more than
              once a minute per order).
            </p>
            <Code label="Response">{`{ "transaction": { "reference": "TXN-20261222-8F3KQ2", "status": "successful", … } }`}</Code>
          </Section>

          <Section id="list" title="List orders">
            <Endpoint method="GET" path="/purchases" scope="Read" />
            <Params
              rows={[
                ['status', 'string?', 'successful, processing, pending, failed or reversed'],
                ['from, to', 'date?', 'ISO dates; from is inclusive, to is exclusive'],
                ['page', 'integer?', 'Default 1'],
                ['pageSize', 'integer?', '1–100, default 50'],
              ]}
            />
            <Code label="Response">{`{ "items": [ … ], "total": 182, "page": 1, "pageSize": 50 }`}</Code>
          </Section>

          <Section id="webhooks" title="Webhooks">
            <p>
              Add an HTTPS endpoint in Settings › Developers and we’ll POST to it when an order
              settles:
            </p>
            <Params
              rows={[
                ['transaction.successful', 'event', 'Delivered; tokens and PINs included'],
                ['transaction.failed', 'event', 'Failed and refunded to your wallet'],
                ['transaction.reversed', 'event', 'The provider reversed it; refunded'],
                ['ping', 'event', 'Sent by “Send test”'],
              ]}
            />
            <Code label="Body">{`{
  "id": "evt_5c0b3e9f2a7d41c88e6b1f04",
  "event": "transaction.successful",
  "createdAt": "2026-12-22T10:15:05.120Z",
  "data": ${TXN.replace(/\n/g, '\n  ')}
}`}</Code>
            <ul className="list-disc space-y-2 pl-5">
              <li>Answer with any 2xx status within 10 seconds. Do slow work afterwards.</li>
              <li>
                Anything else is retried after 1 minute, 5 minutes, 30 minutes, 2 hours, 6 hours and
                12 hours. After 50 failures in a row the webhook is switched off and we email you.
              </li>
              <li>
                The same event can arrive more than once. Use <code className="font-mono">id</code>{' '}
                (or the order reference) to ignore repeats.
              </li>
            </ul>
          </Section>

          <Section id="signatures" title="Checking signatures">
            <p>
              Every delivery has an <code className="font-mono">X-Nine-Signature</code> header:{' '}
              <code className="font-mono">t=&lt;unix seconds&gt;,v1=&lt;hex&gt;</code>, where{' '}
              <code className="font-mono">v1</code> is the HMAC-SHA256 of{' '}
              <code className="font-mono">{'"<t>.<raw body>"'}</code> using your signing secret.
              Check it against the raw body (before parsing JSON), and reject times more than 5
              minutes old.
            </p>
            <Code label="Node.js">{`import crypto from 'node:crypto';

export function verify(rawBody, header, secret) {
  const { t, v1 } = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const expected = crypto.createHmac('sha256', secret).update(\`\${t}.\${rawBody}\`).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(v1));
}`}</Code>
            <Code label="PHP">{`function nine_verify(string $raw, string $header, string $secret): bool {
    parse_str(str_replace(',', '&', $header), $p);
    if (abs(time() - (int) $p['t']) > 300) return false;
    $expected = hash_hmac('sha256', $p['t'] . '.' . $raw, $secret);
    return hash_equals($expected, $p['v1']);
}`}</Code>
          </Section>
        </div>
      </div>
    </>
  );
}
