import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Eye, EyeOff, ImagePlus, Monitor, Smartphone, Trash2, Upload } from 'lucide-react';
import {
  Button,
  Callout,
  Card,
  Input,
  Select,
  Skeleton,
  StatCard,
  Toggle,
  useToast,
} from '../../../components/ui/index.js';
import {
  ActionModal,
  AdminPage,
  TextArea,
  Tabs,
  fromLagosInput,
  toLagosInput,
} from '../../../components/admin/kit.jsx';
import { useCan, NoPermission } from '../../../components/admin/AdminGate.jsx';
import DateRange, { presetRange } from '../../../components/admin/DateRange.jsx';
import { StackedBars } from '../../../components/admin/charts.jsx';
import { MARQUEE_DEFAULT } from '../../../components/content/Banners.jsx';
import { api } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { PREVIEW_MESSAGE } from './BannerPreview.jsx';
import {
  AUDIENCE_OPTIONS,
  FREQUENCY_OPTIONS,
  PLATFORM_LABELS,
  StateBadge,
  TYPE_LABELS,
  contrast,
  ctaTarget,
  imageUrls,
  toPreview,
} from './shared.jsx';

const DEFAULT_STYLE = {
  marquee: { speed: 'normal', ...MARQUEE_DEFAULT },
  announcement: { tone: 'info' },
};

function blank(type, placements) {
  return {
    type,
    name: '',
    placement: Object.keys(placements?.[type] || {})[0] || '',
    title: '',
    body: '',
    ctaText: '',
    ctaLink: '',
    image: null,
    imageWidth: null,
    imageHeight: null,
    imageAlt: '',
    platforms: ['web', 'ios', 'android'],
    audience: { kind: 'all' },
    frequency: { kind: type === 'popup' ? 'daily' : 'always' },
    style: DEFAULT_STYLE[type] || null,
    dismissible: true,
    allowNeverAgain: type === 'popup',
    priority: 0,
    startsAt: '',
    endsAt: '',
    users: '',
  };
}

const fromBanner = (b) => ({
  ...b,
  title: b.title || '',
  body: b.body || '',
  ctaText: b.ctaText || '',
  ctaLink: b.ctaLink || '',
  imageAlt: b.imageAlt || '',
  style: b.style || DEFAULT_STYLE[b.type] || null,
  startsAt: toLagosInput(b.startsAt),
  endsAt: toLagosInput(b.endsAt),
  users: (b.audience.userIds || []).join('\n'),
});

function toBody(f) {
  const audience = { kind: f.audience.kind };
  if (['new', 'inactive'].includes(f.audience.kind))
    audience.days = Number(f.audience.days) || (f.audience.kind === 'new' ? 7 : 30);
  if (f.audience.kind === 'tier') audience.tiers = f.audience.tiers || [];
  if (f.audience.kind === 'users')
    audience.userIds = f.users
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  const frequency = { kind: f.frequency.kind };
  if (f.frequency.kind === 'hours') frequency.hours = Number(f.frequency.hours) || 24;
  const withStyle = f.type === 'marquee' || f.type === 'announcement';
  return {
    type: f.type,
    name: f.name.trim(),
    placement: f.placement,
    title: f.title || null,
    body: f.body || null,
    ctaText: f.ctaText || null,
    ctaLink: f.ctaLink || null,
    image: f.image || null,
    imageWidth: f.image ? f.imageWidth : null,
    imageHeight: f.image ? f.imageHeight : null,
    imageAlt: f.image ? f.imageAlt || null : null,
    platforms: f.platforms,
    audience,
    frequency,
    style: withStyle ? f.style : null,
    dismissible: f.dismissible,
    allowNeverAgain: f.type === 'popup' && f.allowNeverAgain,
    priority: Number(f.priority) || 0,
    startsAt: fromLagosInput(f.startsAt),
    endsAt: fromLagosInput(f.endsAt),
  };
}

const readBase64 = (file) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(new Error('That file couldn’t be read.'));
    r.readAsDataURL(file);
  });

/* ------------------------------------------------------------------------------------------ */

const DEVICES = {
  desktop: { width: 1280, height: 760 },
  mobile: { width: 390, height: 760 },
};

/** The banner as customers see it, at real desktop or phone width, scaled to fit. */
function PreviewFrame({ banner, device }) {
  const frame = useRef(null);
  const box = useRef(null);
  const [scale, setScale] = useState(1);
  const [ready, setReady] = useState(0); // bumps each time a frame says it's ready
  const { width, height } = DEVICES[device];

  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([e]) => setScale(Math.min(1, e.contentRect.width / width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [width]);
  useEffect(() => {
    const onMessage = (e) => {
      if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow) return;
      if (e.data?.type === `${PREVIEW_MESSAGE}:ready`) setReady((r) => r + 1);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  useEffect(() => {
    if (ready)
      frame.current?.contentWindow?.postMessage(
        { type: PREVIEW_MESSAGE, banner },
        window.location.origin,
      );
  }, [ready, banner]);

  return (
    <div ref={box} className="w-full">
      <div
        className="mx-auto overflow-hidden rounded-card border border-line bg-bg"
        style={{ width: width * scale, height: height * scale }}
      >
        <iframe
          ref={frame}
          key={device}
          title={`Preview on ${device === 'desktop' ? 'desktop' : 'a phone'}`}
          src="/preview/banner"
          tabIndex={-1}
          width={width}
          height={height}
          style={{ transform: `scale(${scale})`, transformOrigin: '0 0' }}
          className="block border-0"
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------ */

function Analytics({ id }) {
  const [period, setPeriod] = useState({ value: presetRange('30d'), preset: '30d' });
  const { from, to } = period.value;
  const q = useQuery({
    queryKey: ['admin', 'banner-analytics', id, from, to],
    queryFn: () => api(`/admin/banners/${id}/analytics?from=${from}&to=${to}`),
    placeholderData: (p) => p,
  });
  const a = q.data;
  return (
    <Card className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="font-heading text-xl font-semibold">Analytics</h2>
        <DateRange
          value={period.value}
          preset={period.preset}
          onChange={(value, preset) => setPeriod({ value, preset })}
        />
      </div>
      {!a ? (
        <Skeleton className="h-40" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard bare label="Impressions" value={a.totals.impressions.toLocaleString()} />
            <StatCard bare label="Unique viewers" value={a.totals.viewers.toLocaleString()} />
            <StatCard bare label="Clicks" value={a.totals.clicks.toLocaleString()} />
            <StatCard
              bare
              label="Click-through rate"
              value={`${a.totals.ctr}%`}
              hint={`${a.totals.dismissals.toLocaleString()} closed or hidden`}
            />
          </div>
          {a.daily.length > 0 && (
            <figure>
              <figcaption className="mb-2 text-sm text-muted">Impressions per day</figcaption>
              <StackedBars
                data={a.daily.map((d) => ({
                  label: d.day.slice(5),
                  values: { impressions: d.impressions },
                }))}
                series={[{ key: 'impressions', label: 'Impressions' }]}
                format={(v) => Number(v).toLocaleString()}
                ariaLabel="Impressions per day. The table below has the figures by platform."
              />
            </figure>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-[15px]">
              <caption className="sr-only">By platform</caption>
              <thead className="text-left text-sm text-muted">
                <tr>
                  <th className="py-2 font-medium">Platform</th>
                  <th className="py-2 text-right font-medium">Impressions</th>
                  <th className="py-2 text-right font-medium">Viewers</th>
                  <th className="py-2 text-right font-medium">Clicks</th>
                  <th className="py-2 text-right font-medium">CTR</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(a.platforms).map(([p, s]) => (
                  <tr key={p} className="border-t border-line/60">
                    <td className="py-2">{PLATFORM_LABELS[p]}</td>
                    <td className="py-2 text-right tabular-nums">{s.impressions}</td>
                    <td className="py-2 text-right tabular-nums">{s.viewers}</td>
                    <td className="py-2 text-right tabular-nums">{s.clicks}</td>
                    <td className="py-2 text-right tabular-nums">{s.ctr}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------------------------------ */

function Section({ title, children }) {
  return (
    <Card className="space-y-4">
      <h2 className="font-heading text-lg font-semibold">{title}</h2>
      {children}
    </Card>
  );
}

function Check({ label, checked, onChange }) {
  return (
    <label className="flex items-center gap-2 text-[15px]">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-5 w-5 rounded border-line bg-surface-2 accent-[#FBBC04]"
      />
      {label}
    </label>
  );
}

function Switch({ label, hint, checked, onChange }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <p className="text-[15px] font-medium">{label}</p>
        {hint && <p className="text-sm text-muted">{hint}</p>}
      </div>
      <Toggle checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

/** Admin › Content › new or edit: form on the left, live preview (and analytics) on the right. */
export default function BannerEditor() {
  const { id } = useParams();
  const isNew = !id;
  const [params] = useSearchParams();
  const can = useCan();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  useDocumentMeta(`${isNew ? 'New banner' : 'Edit banner'} | Admin`);

  const meta = useQuery({
    queryKey: ['admin', 'banners', ''],
    queryFn: () => api('/admin/banners'),
    enabled: can('content.manage'),
  });
  const existing = useQuery({
    queryKey: ['admin', 'banner', id],
    queryFn: () => api(`/admin/banners/${id}`),
    enabled: !isNew && can('content.manage'),
  });
  const placements = meta.data?.placements;
  const [form, setForm] = useState(null);
  const [device, setDevice] = useState('desktop');
  const [action, setAction] = useState(null);

  useEffect(() => {
    if (form) return;
    if (isNew && placements) {
      const t = TYPE_LABELS[params.get('type')] ? params.get('type') : 'popup';
      setForm(blank(t, placements));
    } else if (existing.data) setForm(fromBanner(existing.data));
  }, [form, isNew, placements, existing.data, params]);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const preview = useMemo(() => form && toPreview(form), [form]);

  const save = useSubmit(async (publish) => {
    const body = toBody(form);
    const out = isNew
      ? await api('/admin/banners', { method: 'POST', body: { ...body, publish } })
      : await api(`/admin/banners/${id}`, { method: 'PUT', body });
    qc.invalidateQueries({ queryKey: ['admin', 'banners'] });
    qc.setQueryData(['admin', 'banner', out.id], out);
    toast.success(isNew ? (publish ? 'Banner published' : 'Draft saved') : 'Changes saved');
    if (isNew) navigate(`/admin/content/${out.id}`, { replace: true });
    else setForm(fromBanner(out));
    return out;
  });
  const upload = useSubmit(async (file) => {
    if (file.size > 8_000_000) throw new Error('Images can be up to 8 MB.');
    const contentBase64 = await readBase64(file);
    const { image } = await api('/admin/banners/images', {
      method: 'POST',
      body: { contentBase64, fileName: file.name },
    });
    set({ image: image.key, imageWidth: image.width, imageHeight: image.height });
  });

  if (!can('content.manage')) return <NoPermission />;
  if (existing.isError)
    return (
      <AdminPage title="Banner" back={{ to: '/admin/content', label: 'Content' }}>
        <Callout tone="danger">{existing.error.message}</Callout>
      </AdminPage>
    );
  if (!form)
    return (
      <AdminPage title="Banner" back={{ to: '/admin/content', label: 'Content' }}>
        <Skeleton className="h-96" />
      </AdminPage>
    );

  const b = existing.data;
  const archived = b?.status === 'archived';
  const err = save.fields;
  const typePlacements = placements?.[form.type] || {};
  const needsImage = form.type === 'hero';
  const textOnly = form.type === 'marquee' || form.type === 'announcement';
  const ctaBad = form.ctaLink && ctaTarget(form.ctaLink) === undefined;
  const ratio =
    form.type === 'marquee' ? contrast(form.style?.background, form.style?.color) : null;
  const setStatus = (status, label) =>
    api(`/admin/banners/${id}/status`, { method: 'POST', body: { status } }).then((out) => {
      qc.setQueryData(['admin', 'banner', id], out);
      qc.invalidateQueries({ queryKey: ['admin', 'banners'] });
      toast.success(label);
    });

  const actions = isNew ? (
    <>
      <Button variant="secondary" loading={save.pending} onClick={() => save.run(false)}>
        Save draft
      </Button>
      <Button loading={save.pending} onClick={() => save.run(true)}>
        Publish
      </Button>
    </>
  ) : (
    <>
      {b.status === 'draft' && b.stats.impressions === 0 && (
        <Button
          variant="ghost"
          leftIcon={Trash2}
          onClick={() =>
            setAction({
              title: `Delete “${b.name}”?`,
              body: 'It has never been shown, so no analytics are lost.',
              cta: 'Delete',
              tone: 'danger',
              run: () => api(`/admin/banners/${id}`, { method: 'DELETE' }),
              done: () => {
                qc.invalidateQueries({ queryKey: ['admin', 'banners'] });
                toast.success('Banner deleted');
                navigate('/admin/content', { replace: true });
              },
            })
          }
        >
          Delete
        </Button>
      )}
      {!archived && (
        <Button
          variant="secondary"
          leftIcon={Archive}
          onClick={() =>
            setAction({
              title: `Archive “${b.name}”?`,
              body: 'It stops showing everywhere and can’t be edited again. Its analytics are kept.',
              cta: 'Archive',
              tone: 'danger',
              run: () => setStatus('archived', 'Banner archived'),
            })
          }
        >
          Archive
        </Button>
      )}
      {b.status === 'published' && (
        <Button
          variant="secondary"
          leftIcon={EyeOff}
          onClick={() =>
            setAction({
              title: 'Unpublish?',
              body: 'It stops showing straight away and goes back to draft.',
              cta: 'Unpublish',
              run: () => setStatus('draft', 'Banner unpublished'),
            })
          }
        >
          Unpublish
        </Button>
      )}
      {!archived && (
        <Button variant="secondary" loading={save.pending} onClick={() => save.run()}>
          Save changes
        </Button>
      )}
      {b.status === 'draft' && (
        <Button
          leftIcon={Eye}
          onClick={() =>
            setAction({
              title: 'Publish this banner?',
              body: 'Saved changes go live for the audience and dates you set. Save any edits first.',
              cta: 'Publish',
              run: () => setStatus('published', 'Banner published'),
            })
          }
        >
          Publish
        </Button>
      )}
    </>
  );

  return (
    <AdminPage
      title={isNew ? 'New banner' : b.name}
      description={
        isNew ? 'It stays a draft until you publish it.' : TYPE_LABELS[b.type] + ' · ' + b.id
      }
      back={{ to: '/admin/content', label: 'Content' }}
      actions={actions}
    >
      {!isNew && (
        <div className="flex items-center gap-2">
          <StateBadge state={b.state} />
          {b.state === 'scheduled' && (
            <span className="text-sm text-muted">Goes live at its start time.</span>
          )}
        </div>
      )}
      {archived && (
        <Callout tone="info">Archived banners can’t be changed. Make a new one instead.</Callout>
      )}
      {save.error && !Object.keys(err).length && (
        <Callout tone="danger">{save.error.message}</Callout>
      )}
      {Object.keys(err).length > 0 && (
        <Callout tone="danger" title="Check the highlighted fields">
          {Object.values(err).filter(Boolean)[0]}
        </Callout>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <fieldset disabled={archived} className="min-w-0 space-y-6">
          <legend className="sr-only">Banner details</legend>
          <Section title="Basics">
            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                label="Type"
                value={form.type}
                disabled={!isNew}
                onChange={(e) => setForm(blank(e.target.value, placements))}
                options={Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label }))}
              />
              <Select
                label="Where it shows"
                value={form.placement}
                error={err.placement}
                onChange={(e) => set({ placement: e.target.value })}
                options={Object.entries(typePlacements).map(([value, label]) => ({
                  value,
                  label,
                }))}
              />
            </div>
            <Input
              label="Name (staff only)"
              required
              maxLength={100}
              value={form.name}
              error={err.name}
              hint="Helps you find it in lists and reports. Customers never see it."
              onChange={(e) => set({ name: e.target.value })}
            />
          </Section>

          <Section title="Content">
            {!textOnly && (
              <div className="space-y-3">
                <p className="text-[15px] font-medium">
                  Image{needsImage && <span className="ml-1 text-flame">*</span>}
                </p>
                {form.image ? (
                  <div className="flex flex-wrap items-center gap-4">
                    <img
                      src={imageUrls(form.image).mobileFallback}
                      alt=""
                      className="h-24 w-auto max-w-[220px] rounded-lg border border-line object-cover"
                    />
                    <div className="space-y-2 text-sm text-muted">
                      <p>
                        {form.imageWidth} × {form.imageHeight} px. Saved at web and phone sizes.
                      </p>
                      <div className="flex gap-2">
                        <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line px-3 py-1.5 text-white hover:bg-white/5 focus-within:ring-2 focus-within:ring-primary/60">
                          <Upload className="h-4 w-4" aria-hidden /> Replace
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="sr-only"
                            onChange={(e) => e.target.files[0] && upload.run(e.target.files[0])}
                          />
                        </label>
                        <Button size="sm" variant="ghost" onClick={() => set({ image: null })}>
                          Remove
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <label className="flex cursor-pointer flex-col items-center gap-2 rounded-card border border-dashed border-line-strong p-6 text-center hover:bg-white/[0.03] focus-within:ring-2 focus-within:ring-primary/60">
                    <ImagePlus className="h-8 w-8 text-primary" aria-hidden />
                    <span className="font-medium">
                      {upload.pending ? 'Uploading…' : 'Upload an image'}
                    </span>
                    <span className="text-sm text-muted">
                      JPG, PNG or WebP up to 8 MB, at least 300 × 100 px.{' '}
                      {form.type === 'hero' ? 'Wide images (about 2:1) work best.' : ''}
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      onChange={(e) => e.target.files[0] && upload.run(e.target.files[0])}
                    />
                  </label>
                )}
                {(upload.error || err.image) && (
                  <p role="alert" className="text-sm text-danger">
                    {upload.fields.image || upload.error?.message || err.image}
                  </p>
                )}
                {form.image && (
                  <Input
                    label="Image description"
                    maxLength={160}
                    value={form.imageAlt}
                    error={err.imageAlt}
                    hint="Read out by screen readers. Describe any words in the image."
                    onChange={(e) => set({ imageAlt: e.target.value })}
                  />
                )}
              </div>
            )}
            <Input
              label="Title"
              maxLength={120}
              value={form.title}
              error={err.title}
              onChange={(e) => set({ title: e.target.value })}
            />
            <TextArea
              label={textOnly ? 'Message' : 'Text'}
              required={textOnly}
              maxLength={textOnly ? 300 : 600}
              rows={textOnly ? 2 : 3}
              value={form.body}
              error={err.body}
              onChange={(e) => set({ body: e.target.value })}
            />
            <div className="grid gap-4 sm:grid-cols-[1fr_1.4fr]">
              <Input
                label="Button text"
                maxLength={40}
                value={form.ctaText}
                error={err.ctaText}
                onChange={(e) => set({ ctaText: e.target.value })}
              />
              <Input
                label="Button link"
                maxLength={255}
                value={form.ctaLink}
                error={
                  err.ctaLink || (ctaBad ? 'Use a link in one of the forms below.' : undefined)
                }
                hint="An app page (/app/wallet), a service (service:electricity-bill or service:data/mtn-data) or a website (https://…)."
                onChange={(e) => set({ ctaLink: e.target.value })}
              />
            </div>
            {form.type === 'marquee' && (
              <div className="grid gap-4 sm:grid-cols-3">
                <Select
                  label="Speed"
                  value={form.style?.speed || 'normal'}
                  onChange={(e) => set({ style: { ...form.style, speed: e.target.value } })}
                  options={[
                    { value: 'slow', label: 'Slow' },
                    { value: 'normal', label: 'Normal' },
                    { value: 'fast', label: 'Fast' },
                  ]}
                />
                {[
                  ['background', 'Background'],
                  ['color', 'Text colour'],
                ].map(([k, label]) => (
                  <Input
                    key={k}
                    label={label}
                    type="color"
                    inputClassName="h-12 cursor-pointer p-1"
                    value={form.style?.[k] || MARQUEE_DEFAULT[k]}
                    onChange={(e) =>
                      set({ style: { ...form.style, [k]: e.target.value.toUpperCase() } })
                    }
                  />
                ))}
                {ratio != null && ratio < 4.5 && (
                  <Callout tone="warning" className="sm:col-span-3">
                    These colours are hard to read (contrast {ratio}:1). Aim for at least 4.5:1.
                  </Callout>
                )}
              </div>
            )}
            {form.type === 'announcement' && (
              <Select
                label="Style"
                value={form.style?.tone || 'info'}
                onChange={(e) => set({ style: { tone: e.target.value } })}
                options={[
                  { value: 'info', label: 'Information (blue)' },
                  { value: 'warning', label: 'Warning (amber)' },
                  { value: 'success', label: 'Good news (green)' },
                ]}
              />
            )}
          </Section>

          <Section title="Who sees it">
            <fieldset className="space-y-2">
              <legend className="mb-1 text-[15px] font-medium">Platforms</legend>
              <div className="flex flex-wrap gap-5">
                {Object.entries(PLATFORM_LABELS).map(([p, label]) => (
                  <Check
                    key={p}
                    label={label}
                    checked={form.platforms.includes(p)}
                    onChange={(on) =>
                      set({
                        platforms: on
                          ? [...form.platforms, p]
                          : form.platforms.filter((x) => x !== p),
                      })
                    }
                  />
                ))}
              </div>
              {err.platforms && (
                <p role="alert" className="text-sm text-danger">
                  {err.platforms}
                </p>
              )}
            </fieldset>
            <Select
              label="Audience"
              value={form.audience.kind}
              error={err.audience}
              hint={
                form.audience.kind === 'all'
                  ? 'Includes visitors who aren’t signed in.'
                  : 'Only signed-in customers who match.'
              }
              onChange={(e) => set({ audience: { kind: e.target.value } })}
              options={AUDIENCE_OPTIONS}
            />
            {['new', 'inactive'].includes(form.audience.kind) && (
              <Input
                label={
                  form.audience.kind === 'new'
                    ? 'Signed up within (days)'
                    : 'No purchase for (days)'
                }
                type="number"
                min={1}
                max={365}
                className="max-w-[220px]"
                value={form.audience.days ?? (form.audience.kind === 'new' ? 7 : 30)}
                onChange={(e) => set({ audience: { ...form.audience, days: e.target.value } })}
              />
            )}
            {form.audience.kind === 'tier' && (
              <fieldset className="flex flex-wrap gap-5">
                <legend className="mb-2 text-[15px] font-medium">Tiers</legend>
                {[1, 2, 3].map((t) => (
                  <Check
                    key={t}
                    label={`Tier ${t}`}
                    checked={(form.audience.tiers || []).includes(t)}
                    onChange={(on) => {
                      const tiers = form.audience.tiers || [];
                      set({
                        audience: {
                          ...form.audience,
                          tiers: on ? [...tiers, t].sort() : tiers.filter((x) => x !== t),
                        },
                      });
                    }}
                  />
                ))}
              </fieldset>
            )}
            {form.audience.kind === 'users' && (
              <TextArea
                label="Customers"
                rows={4}
                value={form.users}
                hint="Emails or account IDs, one per line (up to 500). Paste a column from a CSV."
                onChange={(e) => set({ users: e.target.value })}
              />
            )}
          </Section>

          <Section title="When and how often">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Starts (Lagos time)"
                type="datetime-local"
                value={form.startsAt}
                hint="Empty: as soon as it’s published."
                onChange={(e) => set({ startsAt: e.target.value })}
              />
              <Input
                label="Ends (Lagos time)"
                type="datetime-local"
                value={form.endsAt}
                error={err.endsAt}
                hint="Empty: until you unpublish it."
                onChange={(e) => set({ endsAt: e.target.value })}
              />
              <Select
                label="Show it"
                value={form.frequency.kind}
                onChange={(e) => set({ frequency: { kind: e.target.value } })}
                options={FREQUENCY_OPTIONS}
                hint="Counted per signed-in customer."
              />
              {form.frequency.kind === 'hours' ? (
                <Input
                  label="Hours between showings"
                  type="number"
                  min={1}
                  max={720}
                  value={form.frequency.hours ?? 24}
                  onChange={(e) => set({ frequency: { ...form.frequency, hours: e.target.value } })}
                />
              ) : (
                <Input
                  label="Priority"
                  type="number"
                  min={-100}
                  max={100}
                  value={form.priority}
                  hint="Higher shows first when several match."
                  onChange={(e) => set({ priority: e.target.value })}
                />
              )}
              {form.frequency.kind === 'hours' && (
                <Input
                  label="Priority"
                  type="number"
                  min={-100}
                  max={100}
                  value={form.priority}
                  hint="Higher shows first when several match."
                  onChange={(e) => set({ priority: e.target.value })}
                />
              )}
            </div>
            {(form.type === 'popup' || form.type === 'announcement') && (
              <Switch
                label="Can be closed"
                hint={
                  form.type === 'popup'
                    ? 'Off: no × button and tapping outside does nothing; “Not now” still closes it.'
                    : 'Shows a × so customers can hide it.'
                }
                checked={form.dismissible}
                onChange={(v) => set({ dismissible: v })}
              />
            )}
            {form.type === 'popup' && (
              <Switch
                label="Offer “Don’t show this again”"
                hint="Signed-in customers who choose it never see this pop-up again."
                checked={form.allowNeverAgain}
                onChange={(v) => set({ allowNeverAgain: v })}
              />
            )}
          </Section>
        </fieldset>

        <div className="min-w-0 space-y-6">
          <Card className="space-y-4 xl:sticky xl:top-24">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-heading text-lg font-semibold">Preview</h2>
              <Tabs
                label="Preview size"
                value={device}
                onChange={setDevice}
                tabs={[
                  {
                    value: 'desktop',
                    label: (
                      <>
                        <Monitor className="h-4 w-4" aria-hidden /> Desktop
                      </>
                    ),
                  },
                  {
                    value: 'mobile',
                    label: (
                      <>
                        <Smartphone className="h-4 w-4" aria-hidden /> Phone
                      </>
                    ),
                  },
                ]}
              />
            </div>
            <PreviewFrame banner={preview} device={device} />
            <p className="text-sm text-muted">
              Live preview of your edits. Clicks here aren’t counted. Audience, dates and frequency
              aren’t simulated.
            </p>
          </Card>
          {!isNew && <Analytics id={id} />}
          {!isNew && b.audience.kind === 'users' && (
            <Card>
              <p className="text-sm text-muted">
                Targets {b.audience.userIds.length} customer
                {b.audience.userIds.length === 1 ? '' : 's'}.{' '}
                <Link to="/admin/users" className="text-primary hover:underline">
                  Find customers
                </Link>
              </p>
            </Card>
          )}
        </div>
      </div>
      <ActionModal action={action} onClose={() => setAction(null)} onDone={(_, a) => a.done?.()} />
    </AdminPage>
  );
}
