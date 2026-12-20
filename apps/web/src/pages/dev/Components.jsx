import { useState } from 'react';
import {
  Zap,
  Globe,
  Phone,
  Flame,
  Fuel,
  Tv,
  Droplet,
  LayoutGrid,
  Wallet,
  ShoppingCart,
  CheckCircle2,
  BarChart3,
  Users,
  ArrowLeftRight,
  Smartphone,
  Coins,
  HandCoins,
  ArrowRight,
  Lock,
  Menu,
  Plus,
  Receipt,
  Hash,
} from 'lucide-react';
import { formatNaira } from '@nine/shared/money';
import {
  Button,
  Card,
  SectionTitle,
  Badge,
  StatusBadge,
  Input,
  Select,
  Callout,
  StatCard,
  ServiceTile,
  AmountChipGroup,
  NetworkTileGroup,
  Stepper,
  OrderSummary,
  DataTable,
  Skeleton,
  EmptyState,
  Modal,
  Drawer,
  useToast,
  Spinner,
} from '../../components/ui/index.js';
import BrandLogo from '../../components/BrandLogo.jsx';
import { TOKENS } from '@nine/shared/constants';

const NETWORKS = [
  { name: 'MTN', color: '#FFCC00', textColor: '#000' },
  { name: 'Airtel', color: '#E40000', textColor: '#fff' },
  { name: 'Glo', color: '#1F7A2E', textColor: '#fff' },
  { name: '9mobile', color: '#006B3F', textColor: '#fff' },
];
const AMOUNTS = [10000, 20000, 50000, 100000, 200000, 500000, 1000000]; // kobo

const SERVICES = [
  { icon: Zap, title: 'Electricity Token', subtitle: 'Buy prepaid tokens' },
  { icon: Globe, title: 'Data Bundles', subtitle: 'Stay connected' },
  { icon: Phone, title: 'Airtime Top-Up', subtitle: 'Top up instantly' },
  { icon: Flame, title: 'Gas Payment', subtitle: 'Pay with ease' },
  { icon: Fuel, title: 'Oil Payment', subtitle: 'Fuel your journey' },
  { icon: Tv, title: 'TV Subscription', subtitle: 'Never miss a show' },
];

const TX = [
  {
    id: 1,
    date: 'Dec 7, 2025 • 08:32 AM',
    service: 'Electricity',
    icon: Zap,
    amount: 500000,
    status: 'successful',
  },
  {
    id: 2,
    date: 'Dec 6, 2025 • 06:15 PM',
    service: 'Data',
    icon: Globe,
    amount: 200000,
    status: 'successful',
  },
  {
    id: 3,
    date: 'Dec 6, 2025 • 02:20 PM',
    service: 'Airtime',
    icon: Phone,
    amount: 100000,
    status: 'pending',
  },
  {
    id: 4,
    date: 'Dec 5, 2025 • 07:10 PM',
    service: 'Gas',
    icon: Flame,
    amount: 350000,
    status: 'failed',
  },
  {
    id: 5,
    date: 'Dec 5, 2025 • 11:45 AM',
    service: 'Oil',
    icon: Droplet,
    amount: 600000,
    status: 'reversed',
  },
];

const COLUMNS = [
  { key: 'date', header: 'Date & Time' },
  {
    key: 'service',
    header: 'Service',
    render: (r) => (
      <span className="inline-flex items-center gap-2">
        <r.icon className="h-5 w-5 text-primary" aria-hidden /> {r.service}
      </span>
    ),
  },
  { key: 'amount', header: 'Amount', align: 'right', render: (r) => formatNaira(r.amount) },
  {
    key: 'status',
    header: 'Status',
    align: 'center',
    render: (r) => <StatusBadge status={r.status} />,
  },
];

function Section({ id, title, children }) {
  return (
    <section aria-labelledby={id} className="scroll-mt-6">
      <h2
        id={id}
        className="mb-4 border-b border-line pb-2 font-heading text-sm font-semibold uppercase tracking-widest text-muted"
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

const SWATCHES = Object.entries(TOKENS.color);

export default function Components() {
  const toast = useToast();
  const [network, setNetwork] = useState('MTN');
  const [phone, setPhone] = useState('08123456789');
  const [amount, setAmount] = useState(10000);
  const [other, setOther] = useState(false);
  const [step, setStep] = useState(0);
  const [disco, setDisco] = useState('aedc');
  const [meter, setMeter] = useState('1234567890');
  const [modal, setModal] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [loadingTable, setLoadingTable] = useState(false);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 md:px-8">
      <header className="mb-10 flex flex-wrap items-center justify-between gap-4">
        <BrandLogo />
        <div>
          <h1 className="font-heading text-2xl font-bold md:text-3xl">Component Library</h1>
          <p className="text-sm text-muted">Dev only · /dev/components · Stage 1</p>
        </div>
      </header>

      <div className="flex flex-col gap-14">
        <Section id="tokens" title="Tokens">
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {SWATCHES.map(([name, hex]) => (
              <li key={name} className="overflow-hidden rounded-input border border-line">
                <span className="block h-12" style={{ background: hex }} />
                <span className="block bg-surface-1 px-3 py-2 text-xs">
                  <span className="block font-medium">{name}</span>
                  <span className="text-muted">{hex}</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-6 flex flex-wrap items-end gap-6">
            <p className="font-heading text-4xl font-extrabold">Poppins 800</p>
            <p className="font-heading text-2xl font-semibold">Poppins 600</p>
            <p className="text-lg">Inter 400 body text</p>
            <p className="font-script text-3xl text-primary">Stay Connected Always!</p>
            <p className="font-heading text-2xl font-bold tabular-nums">{formatNaira(1250000)}</p>
          </div>
        </Section>

        <Section id="buttons" title="Buttons & badges">
          <div className="flex flex-wrap items-center gap-3">
            <Button leftIcon={Zap} rightIcon={ArrowRight}>
              Proceed to Pay
            </Button>
            <Button variant="outline">Contact Support</Button>
            <Button variant="secondary" leftIcon={Plus}>
              Fund Wallet
            </Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger">Delete</Button>
            <Button variant="link">See All</Button>
            <Button loading>Paying</Button>
            <Button disabled>Disabled</Button>
            <Button size="sm" variant="outline" rightIcon={ArrowRight}>
              Fund Wallet
            </Button>
            <Button size="lg" leftIcon={Lock} rightIcon={ArrowRight}>
              Proceed to Payment
            </Button>
            <Button size="icon" variant="secondary" aria-label="Open menu">
              <Menu className="h-5 w-5" aria-hidden />
            </Button>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <StatusBadge status="successful" />
            <StatusBadge status="pending" />
            <StatusBadge status="processing" />
            <StatusBadge status="failed" />
            <StatusBadge status="reversed" />
            <Badge tone="primary">Premium</Badge>
            <Badge tone="success" dot>
              Active
            </Badge>
            <Badge tone="count" aria-label="3 unread notifications">
              3
            </Badge>
            <Spinner className="text-primary" />
          </div>
        </Section>

        <Section id="stats" title="Stat cards">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              icon={Users}
              label="Total Users"
              value="12,540"
              delta={12.5}
              trend={[3, 4, 3.5, 5, 4.8, 6, 7, 6.5, 8]}
            />
            <StatCard
              icon={ArrowLeftRight}
              label="Total Transactions"
              value="48,320"
              delta={18.7}
              trend={[2, 3, 2.5, 4, 3, 5, 4.5, 6, 7]}
              sparkColor="flame"
            />
            <StatCard
              icon={Wallet}
              label="Total Revenue"
              value="₦12,850,750"
              delta={20.3}
              trend={[1, 2, 2.2, 3, 2.8, 4, 4.4, 5, 6]}
            />
            <StatCard
              icon={CheckCircle2}
              label="Success Rate"
              value="99.4%"
              delta={-0.2}
              trend={[9, 8.8, 9.1, 9, 9.3, 9.2, 9.4, 9.3, 9.4]}
              sparkColor="success"
            />
          </div>
          <Card className="mt-4">
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-3 sm:divide-x sm:divide-line">
              <StatCard bare icon={ShoppingCart} label="Total Transactions" value="24" delta={12} />
              <StatCard
                bare
                icon={CheckCircle2}
                label="Success Rate"
                value="99.6%"
                className="sm:pl-6"
              />
              <StatCard
                bare
                icon={BarChart3}
                label="Total Spent"
                value={formatNaira(5875000)}
                className="sm:pl-6"
              />
            </div>
          </Card>
        </Section>

        <Section id="services" title="Service tiles">
          <SectionTitle
            action={
              <Button variant="link" rightIcon={ArrowRight}>
                See All
              </Button>
            }
          >
            Our Services
          </SectionTitle>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {SERVICES.map((s) => (
              <ServiceTile key={s.title} href="#services" icon={s.icon} title={s.title} />
            ))}
          </div>
          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              ...SERVICES.slice(0, 5),
              { icon: LayoutGrid, title: 'And More Utilities', subtitle: 'More services' },
            ].map((s) => (
              <ServiceTile key={s.title} variant="row" href="#services" {...s} />
            ))}
          </div>
        </Section>

        <Section
          id="airtime"
          title="Purchase form: network tiles, input, amount chips, review panel"
        >
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.35fr,1fr]">
            <Card>
              <SectionTitle number={1}>Enter Details</SectionTitle>
              <div className="flex flex-col gap-6">
                <div>
                  <p className="mb-2 font-heading text-[15px] font-medium">Mobile Network</p>
                  <NetworkTileGroup networks={NETWORKS} value={network} onChange={setNetwork} />
                </div>
                <Input
                  label="Phone Number"
                  leftIcon={Phone}
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  onClear={() => setPhone('')}
                  error={
                    phone && !/^0\d{10}$/.test(phone)
                      ? 'Enter a valid 11-digit phone number'
                      : undefined
                  }
                />
                <div>
                  <p className="mb-2 font-heading text-[15px] font-medium">Select Amount</p>
                  <AmountChipGroup
                    amounts={AMOUNTS}
                    value={amount}
                    otherSelected={other}
                    onChange={(a) => {
                      setOther(false);
                      setAmount(a);
                    }}
                    onOther={() => setOther(true)}
                  />
                </div>
                <Button
                  size="lg"
                  fullWidth
                  leftIcon={Zap}
                  rightIcon={ArrowRight}
                  onClick={() => toast.success('Airtime purchase successful', { title: 'Done' })}
                >
                  Proceed to Pay
                </Button>
              </div>
            </Card>
            <Card>
              <SectionTitle number={2}>Review &amp; Confirm</SectionTitle>
              <OrderSummary
                header={
                  <div className="grid h-20 place-items-center">
                    <span className="rounded-full border-4 border-primary px-6 py-1 font-heading text-3xl font-extrabold text-primary">
                      {network}
                    </span>
                  </div>
                }
                rows={[
                  { icon: Smartphone, label: 'Phone Number', value: phone || '—' },
                  { icon: Coins, label: 'Amount', value: other ? '—' : formatNaira(amount) },
                  { icon: HandCoins, label: 'Service Fee', value: formatNaira(0) },
                ]}
                total={{ label: 'Total Amount', value: other ? '—' : formatNaira(amount) }}
              >
                <Callout icon={Zap}>
                  Your airtime will be delivered instantly after payment.
                </Callout>
              </OrderSummary>
            </Card>
          </div>
        </Section>

        <Section id="electricity" title="Stepper, select, callout, order summary">
          <Card>
            <Stepper steps={['Enter Details', 'Confirm Payment', 'Get Token']} current={step} />
            <div className="mt-4 flex justify-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
              >
                Back
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setStep((s) => Math.min(3, s + 1))}
              >
                Next step
              </Button>
            </div>
            <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[1.35fr,1fr]">
              <Card className="bg-surface-1">
                <h3 className="mb-5 font-heading text-xl font-semibold">
                  <span className="text-primary">1.</span> Enter Meter Details
                </h3>
                <div className="flex flex-col gap-5">
                  <Select
                    label="Select DisCo"
                    required
                    value={disco}
                    onChange={(e) => setDisco(e.target.value)}
                    leading={
                      <span className="grid h-9 w-11 place-items-center rounded bg-white text-[10px] font-extrabold text-blue-800">
                        AEDC
                      </span>
                    }
                    options={[
                      { value: 'aedc', label: 'AEDC' },
                      { value: 'ikedc', label: 'IKEDC' },
                      { value: 'ekedc', label: 'EKEDC' },
                    ]}
                  />
                  <Input
                    label="Meter Number"
                    required
                    leftIcon={Hash}
                    value={meter}
                    onChange={(e) => setMeter(e.target.value)}
                    onClear={() => setMeter('')}
                    inputMode="numeric"
                  />
                  <Callout title="Tip:">Enter your 10 or 11 digit meter number correctly.</Callout>
                  <Button fullWidth size="lg" rightIcon={ArrowRight}>
                    Check &amp; Continue
                  </Button>
                </div>
              </Card>
              <Card className="bg-surface-1">
                <h3 className="mb-5 font-heading text-xl font-semibold">
                  <span className="text-primary">2.</span> Order Summary
                </h3>
                <OrderSummary
                  header={
                    <div className="flex items-center gap-4">
                      <span className="grid h-14 w-14 place-items-center rounded-full bg-primary text-black">
                        <Zap className="h-7 w-7" aria-hidden />
                      </span>
                      <span>
                        <span className="block font-heading text-lg font-semibold">
                          Electricity Token
                        </span>
                        <span className="text-sm text-muted">{disco.toUpperCase()}</span>
                      </span>
                    </div>
                  }
                  rows={[
                    { label: 'Meter Number:', value: meter || '—' },
                    {
                      label: 'Amount:',
                      value: (
                        <span className="text-2xl font-bold text-primary">
                          {formatNaira(500000)}
                        </span>
                      ),
                    },
                  ]}
                  balance={{ label: 'Wallet Balance:', value: formatNaira(1250000) }}
                >
                  <Button fullWidth size="lg" leftIcon={Lock} rightIcon={ArrowRight}>
                    Proceed to Payment
                  </Button>
                </OrderSummary>
              </Card>
            </div>
          </Card>
        </Section>

        <Section id="table" title="Data table (cards on mobile), skeleton, empty state">
          <Card>
            <SectionTitle
              action={
                <Button size="sm" variant="secondary" onClick={() => setLoadingTable((v) => !v)}>
                  Toggle loading
                </Button>
              }
            >
              Recent Transactions
            </SectionTitle>
            <DataTable
              caption="Recent transactions"
              columns={COLUMNS}
              rows={TX}
              loading={loadingTable}
            />
          </Card>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <Card>
              <EmptyState
                icon={Receipt}
                title="No transactions yet"
                description="Your purchases will show up here once you buy airtime, data or electricity."
                action={<Button size="sm">Buy something</Button>}
              />
            </Card>
            <Card className="flex flex-col gap-3" aria-busy="true">
              <Skeleton className="h-6 w-1/3" />
              <Skeleton className="h-10 w-2/3" />
              <Skeleton className="h-24 w-full" rounded="rounded-card" />
              <div className="flex gap-3">
                <Skeleton className="h-10 w-28" rounded="rounded-full" />
                <Skeleton className="h-10 w-28" rounded="rounded-full" />
              </div>
            </Card>
          </div>
        </Section>

        <Section id="overlays" title="Modal, drawer, toast">
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => setModal(true)}>Open modal</Button>
            <Button variant="outline" onClick={() => setDrawer(true)}>
              Open drawer
            </Button>
            <Button
              variant="secondary"
              onClick={() => toast.success('Wallet funded with ₦5,000.00')}
            >
              Success toast
            </Button>
            <Button
              variant="secondary"
              onClick={() => toast.error('Transaction failed. You have been refunded.')}
            >
              Error toast
            </Button>
            <Button variant="secondary" onClick={() => toast.info('New promo available')}>
              Info toast
            </Button>
          </div>
        </Section>
      </div>

      <Modal
        open={modal}
        onClose={() => setModal(false)}
        title="Top Up More, Save More!"
        description="Enjoy exclusive discounts on all utilities."
        footer={
          <>
            <Button variant="secondary" onClick={() => setModal(false)}>
              Maybe later
            </Button>
            <Button rightIcon={ArrowRight} onClick={() => setModal(false)}>
              Learn More
            </Button>
          </>
        }
      >
        <div className="grid h-40 place-items-center rounded-card bg-gradient-to-br from-primary/30 via-flame/20 to-transparent">
          <Zap className="h-16 w-16 text-primary" aria-hidden />
        </div>
      </Modal>

      <Drawer open={drawer} onClose={() => setDrawer(false)} title="Menu">
        <nav className="flex flex-col gap-1">
          {['Dashboard', 'Buy Utilities', 'Transactions', 'Wallet', 'Profile', 'Settings'].map(
            (l, i) => (
              <a
                key={l}
                href="#overlays"
                className={
                  i === 0
                    ? 'rounded-input bg-primary px-4 py-3 font-heading font-semibold text-black'
                    : 'rounded-input px-4 py-3 hover:bg-white/5'
                }
              >
                {l}
              </a>
            ),
          )}
        </nav>
      </Drawer>
    </div>
  );
}
