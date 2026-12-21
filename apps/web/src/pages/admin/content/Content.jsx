import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Download, ImageOff, Plus } from 'lucide-react';
import {
  Button,
  Card,
  Callout,
  DataTable,
  Select,
  useToast,
} from '../../../components/ui/index.js';
import { Tabs } from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import { presetRange } from '../../../components/admin/DateRange.jsx';
import { api, apiDownload } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { formatLagos } from '../../../lib/wallet.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { PLATFORM_LABELS, StateBadge, TYPE_LABELS, imageUrls } from './shared.jsx';

const TYPE_TABS = [
  { value: '', label: 'All' },
  { value: 'popup', label: 'Pop-ups' },
  { value: 'hero', label: 'Hero slides' },
  { value: 'inline', label: 'Inline ads' },
  { value: 'marquee', label: 'Marquee' },
  { value: 'announcement', label: 'Announcements' },
];

const STATES = [
  { value: '', label: 'Any state (not archived)' },
  { value: 'live', label: 'Live' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'draft', label: 'Draft' },
  { value: 'expired', label: 'Expired' },
  { value: 'archived', label: 'Archived' },
];

const windowText = (b) => {
  if (!b.startsAt && !b.endsAt) return 'No end date';
  const s = b.startsAt ? formatLagos(b.startsAt) : 'Now';
  return b.endsAt ? `${s} – ${formatLagos(b.endsAt)}` : `From ${s}`;
};

function Thumb({ b }) {
  const urls = imageUrls(b.image);
  return urls ? (
    <img
      src={urls.mobileFallback}
      alt=""
      loading="lazy"
      className="h-11 w-16 shrink-0 rounded-lg border border-line object-cover"
    />
  ) : (
    <span
      aria-hidden
      className="grid h-11 w-16 shrink-0 place-items-center rounded-lg border border-line bg-surface-2 text-muted"
    >
      <ImageOff className="h-4 w-4" />
    </span>
  );
}

/** Admin › Content: every banner with its state, reach and click-through. */
export default function Content() {
  useDocumentMeta('Banners | Admin');
  const can = useCan();
  const navigate = useNavigate();
  const toast = useToast();
  const [type, setType] = useState('');
  const [state, setState] = useState('');
  const qs = new URLSearchParams(Object.entries({ type, state }).filter(([, v]) => v)).toString();
  const list = useQuery({
    queryKey: ['admin', 'banners', qs],
    queryFn: () => api(`/admin/banners?${qs}`),
    placeholderData: (p) => p,
    enabled: can('content.manage'),
  });
  const range = presetRange('30d');
  const exportCsv = useSubmit(async () => {
    await apiDownload(
      `/admin/banners/analytics.csv?from=${range.from}&to=${range.to}`,
      'banner-analytics.csv',
    );
    toast.success('Analytics downloaded');
  });
  if (!can('content.manage')) return <NoPermission />;
  const placements = list.data?.placements || {};

  const columns = [
    {
      key: 'name',
      header: 'Banner',
      primary: true,
      render: (b) => (
        <span className="flex items-center gap-3">
          <Thumb b={b} />
          <span className="min-w-0">
            <Link
              to={`/admin/content/${b.id}`}
              className="block truncate font-medium hover:underline"
              onClick={(e) => e.stopPropagation()}
            >
              {b.name}
            </Link>
            <span className="block truncate text-sm text-muted">
              {TYPE_LABELS[b.type]} · {placements[b.type]?.[b.placement] || b.placement}
            </span>
          </span>
        </span>
      ),
    },
    { key: 'state', header: 'State', render: (b) => <StateBadge state={b.state} /> },
    {
      key: 'window',
      header: 'Runs',
      hideOnMobile: true,
      render: (b) => <span className="text-sm">{windowText(b)}</span>,
    },
    {
      key: 'platforms',
      header: 'Platforms',
      hideOnMobile: true,
      render: (b) => b.platforms.map((p) => PLATFORM_LABELS[p]).join(', '),
    },
    {
      key: 'impressions',
      header: 'Impressions',
      align: 'right',
      render: (b) => <span className="tabular-nums">{b.stats.impressions.toLocaleString()}</span>,
    },
    {
      key: 'ctr',
      header: 'CTR',
      align: 'right',
      render: (b) => <span className="tabular-nums">{b.stats.ctr}%</span>,
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[15px] text-muted">
          Pop-ups, slides, ads, the marquee and announcements on web and in the apps.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            leftIcon={Download}
            loading={exportCsv.pending}
            onClick={() => exportCsv.run()}
          >
            Analytics CSV (30 days)
          </Button>
          <Button as={Link} to="/admin/content/new" leftIcon={Plus}>
            New banner
          </Button>
        </div>
      </div>
      <Tabs label="Banner type" value={type} onChange={setType} tabs={TYPE_TABS} />
      <Card padded={false} className="space-y-4 p-4 md:p-5">
        <Select
          label="State"
          className="max-w-xs"
          value={state}
          onChange={(e) => setState(e.target.value)}
          options={STATES}
        />
        {list.isError && <Callout tone="danger">We couldn’t load banners. Try again.</Callout>}
        {exportCsv.error && <Callout tone="danger">{exportCsv.error.message}</Callout>}
        <DataTable
          caption="Banners"
          columns={columns}
          rows={list.data?.items || []}
          rowKey={(b) => b.id}
          loading={list.isPending}
          wide
          onRowClick={(b) => navigate(`/admin/content/${b.id}`)}
          empty={{
            title: 'No banners here yet',
            description: 'Create one with “New banner”. It stays a draft until you publish it.',
          }}
        />
      </Card>
    </div>
  );
}
