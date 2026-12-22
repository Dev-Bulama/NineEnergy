import { ArrowDown, ArrowUp, ImageUp, Plus, Trash2 } from 'lucide-react';
import { Button, Callout, Input, Select } from '../../../components/ui/index.js';
import { TextArea } from '../../../components/admin/kit.jsx';
import { api } from '../../../lib/api.js';
import { useSubmit } from '../../../lib/useSubmit.js';

/**
 * Form for a CMS block, built from the data itself: text becomes inputs, lists can grow,
 * shrink and be reordered, groups nest. Structure (which fields exist) never changes here;
 * the server checks it too.
 */

const LABELS = {
  cta: 'Button',
  primaryCta: 'Main button',
  secondaryCta: 'Second button',
  href: 'Link',
  src: 'Image (WebP)',
  fallback: 'Image (JPEG fallback)',
  alt: 'Image description',
  titleTop: 'Title (first line)',
  titleHighlight: 'Highlighted title',
  A: 'Style A',
  B: 'Style B',
  badges: 'Badges',
  slug: 'Page address',
  icon: 'Icon',
};
const LONG = new Set(['subtitle', 'body', 'summary', 'quote', 'headline', 'note']);

export const humanize = (k) =>
  LABELS[k] ||
  String(k)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (c) => c.toUpperCase());

/** An empty value of the same shape (for "Add item"). */
export function blankLike(v) {
  if (typeof v === 'string') return '';
  if (typeof v === 'number') return 0;
  if (typeof v === 'boolean') return false;
  if (Array.isArray(v)) return [];
  if (v && typeof v === 'object')
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, blankLike(x)]));
  return '';
}

/** Keys every default item shares, plus any that only some have (filled empty). */
function itemShape(items, template) {
  const objects = items.filter((x) => x && typeof x === 'object' && !Array.isArray(x));
  if (!objects.length) return template;
  const merged = {};
  for (const o of objects)
    for (const [k, v] of Object.entries(o)) if (!(k in merged)) merged[k] = v;
  return merged;
}

const itemName = (item, i) =>
  (item && typeof item === 'object' && (item.title || item.name || item.label || item.question)) ||
  `Item ${i + 1}`;

function ListField({ label, value, onChange, path, errors, template, templates, depth }) {
  const scalar = value.length
    ? typeof value[0] !== 'object'
    : !template || typeof template !== 'object';
  const move = (i, d) => {
    const next = [...value];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };
  const remove = (i) => onChange(value.filter((_, j) => j !== i));
  const add = () => onChange([...value, scalar ? '' : blankLike(itemShape(value, template) || {})]);
  const err = errors[path];
  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 text-[15px] font-semibold">{label}</legend>
      {err && (
        <p role="alert" className="text-sm text-danger">
          {err}
        </p>
      )}
      {value.length === 0 && <p className="text-sm text-muted">Nothing here yet.</p>}
      <ol className="space-y-3">
        {value.map((item, i) => {
          const tools = (
            <div className="flex shrink-0 gap-1">
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Move ${itemName(item, i)} up`}
                disabled={i === 0}
                onClick={() => move(i, -1)}
              >
                <ArrowUp className="h-4 w-4" aria-hidden />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Move ${itemName(item, i)} down`}
                disabled={i === value.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown className="h-4 w-4" aria-hidden />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Remove ${itemName(item, i)}`}
                onClick={() => remove(i)}
              >
                <Trash2 className="h-4 w-4" aria-hidden />
              </Button>
            </div>
          );
          if (scalar)
            return (
              <li key={i} className="flex items-end gap-2">
                <Field
                  label={`${label} ${i + 1}`}
                  name={path.split('.').pop()}
                  value={item}
                  path={`${path}.${i}`}
                  errors={errors}
                  onChange={(v) => onChange(value.map((x, j) => (j === i ? v : x)))}
                  className="flex-1"
                />
                {tools}
              </li>
            );
          return (
            <li key={i} className="rounded-card border border-line bg-surface-2/40 p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <p className="truncate font-medium">{itemName(item, i)}</p>
                {tools}
              </div>
              <Group
                value={item}
                path={`${path}.${i}`}
                errors={errors}
                templates={templates}
                depth={depth + 1}
                onChange={(v) => onChange(value.map((x, j) => (j === i ? v : x)))}
              />
            </li>
          );
        })}
      </ol>
      <Button size="sm" variant="secondary" leftIcon={Plus} onClick={add}>
        Add {scalar ? label.toLowerCase().replace(/s$/, '') : 'item'}
      </Button>
    </fieldset>
  );
}

const readBase64 = (file) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(new Error('That file couldn’t be read.'));
    r.readAsDataURL(file);
  });

/** Upload a picture for an image group ({ src, fallback, alt }) instead of typing paths. */
function ImageUpload({ value, onChange, label }) {
  const upload = useSubmit(async (file) => {
    if (file.size > 8_000_000) throw new Error('Images can be up to 8 MB.');
    const contentBase64 = await readBase64(file);
    const { image } = await api('/admin/banners/images', {
      method: 'POST',
      body: { contentBase64, fileName: file.name },
    });
    onChange({
      ...value,
      src: image.urls.web,
      ...('fallback' in value ? { fallback: image.urls.fallback } : {}),
    });
  });
  const preview = value.src || value.fallback;
  return (
    <div className="space-y-3">
      {preview && (
        <img
          src={preview}
          alt=""
          className="max-h-40 rounded-input border border-line bg-surface-2 object-contain"
        />
      )}
      <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border border-primary px-4 text-sm font-semibold text-primary hover:bg-primary/10 focus-within:ring-2 focus-within:ring-primary">
        <ImageUp className="h-4 w-4" aria-hidden />
        {upload.pending ? 'Uploading…' : `Upload image for ${label}`}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          disabled={upload.pending}
          onChange={(e) => {
            const f = e.target.files[0];
            e.target.value = '';
            if (f) upload.run(f);
          }}
        />
      </label>
      <p className="text-xs text-muted">
        JPG, PNG or WebP up to 8 MB. We make web and phone sizes for you. Save to publish.
      </p>
      {upload.error && <Callout tone="danger">{upload.error.message}</Callout>}
    </div>
  );
}

function Field({ label, name, value, onChange, path, errors, templates, depth = 0, className }) {
  const error = errors[path];
  if (typeof value === 'string') {
    if (name === 'style' && ['A', 'B'].includes(value))
      return (
        <Select
          label={label}
          value={value}
          error={error}
          className={className}
          onChange={(e) => onChange(e.target.value)}
          options={[
            { value: 'A', label: 'A: customer holding the app' },
            { value: 'B', label: 'B: house, bulb, gas and fuel' },
          ]}
        />
      );
    if (LONG.has(name) || value.length > 90)
      return (
        <TextArea
          label={label}
          value={value}
          error={error}
          rows={3}
          className={className}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    return (
      <Input
        label={label}
        value={value}
        error={error}
        className={className}
        hint={
          name === 'href'
            ? 'A site path (/signup), #section or https:// link.'
            : name === 'icon'
              ? 'Icon name, e.g. zap, globe, phone, flame, droplet, shield-check.'
              : undefined
        }
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  if (typeof value === 'number')
    return (
      <Input
        label={label}
        type="number"
        value={value}
        error={error}
        className={className}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    );
  if (Array.isArray(value))
    return (
      <ListField
        label={label}
        value={value}
        onChange={onChange}
        path={path}
        errors={errors}
        template={templates?.[path.replace(/\.\d+(?=\.|$)/g, '')]}
        templates={templates}
        depth={depth}
      />
    );
  if (value && typeof value === 'object')
    return (
      <fieldset className="space-y-4 rounded-card border border-line p-4">
        <legend className="px-1 text-[15px] font-semibold">{label}</legend>
        {typeof value.src === 'string' && (
          <ImageUpload value={value} onChange={onChange} label={label} />
        )}
        <Group
          value={value}
          path={path}
          errors={errors}
          templates={templates}
          depth={depth + 1}
          onChange={onChange}
        />
      </fieldset>
    );
  return null;
}

function Group({ value, onChange, path, errors, templates, depth }) {
  return (
    <div className="space-y-4">
      {Object.entries(value).map(([k, v]) => (
        <Field
          key={k}
          label={humanize(k)}
          name={k}
          value={v}
          path={`${path}.${k}`}
          errors={errors}
          templates={templates}
          depth={depth}
          onChange={(nv) => onChange({ ...value, [k]: nv })}
        />
      ))}
    </div>
  );
}

/** Edits `value` (a block's content); `path` is the block key, matching the API's error keys. */
export default function ShapeEditor({ value, onChange, path, errors = {}, templates }) {
  if (Array.isArray(value))
    return (
      <ListField
        label="Items"
        value={value}
        onChange={onChange}
        path={path}
        errors={errors}
        templates={templates}
        template={templates?.[path]}
        depth={0}
      />
    );
  return (
    <Group
      value={value}
      onChange={onChange}
      path={path}
      errors={errors}
      templates={templates}
      depth={0}
    />
  );
}
