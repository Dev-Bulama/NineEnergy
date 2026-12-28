import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bold,
  Heading2,
  ImagePlus,
  Info,
  Link2,
  List,
  ListOrdered,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  Badge,
  Button,
  Callout,
  Card,
  Input,
  Skeleton,
  Toggle,
  useToast,
} from '../../../components/ui/index.js';
import {
  ActionModal,
  AdminPage,
  Tabs,
  TextArea,
  fromLagosInput,
  toLagosInput,
} from '../../../components/admin/kit.jsx';
import PostBody from '../../../components/public/PostBody.jsx';
import { api } from '../../../lib/api.js';
import { readBase64 } from '../../../lib/readBase64.js';
import { useSubmit } from '../../../lib/useSubmit.js';
import { useDocumentMeta } from '../../../lib/useDocumentTitle.js';
import { POST_STATE } from './Blog.jsx';

const EMPTY = {
  title: '',
  excerpt: '',
  body: '',
  category: '',
  authorName: '',
  coverKey: null,
  cover: null,
  coverAlt: '',
  isPublished: false,
  publishAt: '',
};

/** Upload a picture; returns { key, urls }. */
async function upload(file) {
  const out = await api('/admin/blog/images', {
    method: 'POST',
    body: { contentBase64: await readBase64(file), fileName: file.name },
  });
  return out.image;
}

/** Admin › Blog › New / Edit post. */
export default function BlogEditor() {
  const { id } = useParams();
  const isNew = id === 'new';
  const nav = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  useDocumentMeta(isNew ? 'New post | Admin' : 'Edit post | Admin');
  const post = useQuery({
    queryKey: ['admin', 'blog', 'post', id],
    queryFn: ({ signal }) => api(`/admin/blog/${id}`, { signal }),
    enabled: !isNew,
  });
  const all = useQuery({
    queryKey: ['admin', 'blog', ''],
    queryFn: ({ signal }) => api('/admin/blog', { signal }),
  });
  const categories = [...new Set((all.data?.items || []).map((p) => p.category).filter(Boolean))];

  const [f, setF] = useState(EMPTY);
  const [tab, setTab] = useState('write');
  const [busy, setBusy] = useState(null); // 'cover' | 'image'
  const [action, setAction] = useState(null);
  const bodyRef = useRef(null);
  const selection = useRef(null); // where to put the cursor once the new text is on screen
  const coverInput = useRef(null);
  const imageInput = useRef(null);

  useEffect(() => {
    if (isNew) setF(EMPTY);
    else if (post.data)
      setF({
        ...EMPTY,
        ...post.data,
        // A scheduled post shows its date; a live one keeps the date it went out.
        publishAt: post.data.state === 'draft' ? '' : toLagosInput(post.data.publishedAt),
      });
  }, [isNew, post.data]);

  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));

  /** Wrap the selected words, or add a line, in the body. */
  const insert = (before, after = '', placeholder = '') => {
    const el = bodyRef.current;
    const start = el?.selectionStart ?? f.body.length;
    const end = el?.selectionEnd ?? f.body.length;
    const chosen = f.body.slice(start, end) || placeholder;
    const next = f.body.slice(0, start) + before + chosen + after + f.body.slice(end);
    const at = start + before.length;
    selection.current = [at, at + chosen.length];
    setF((v) => ({ ...v, body: next }));
    setTab('write');
  };
  useLayoutEffect(() => {
    if (!selection.current || !bodyRef.current) return;
    bodyRef.current.focus();
    bodyRef.current.setSelectionRange(...selection.current);
    selection.current = null;
  }, [f.body, tab]);
  const line = (prefix, placeholder) => {
    const el = bodyRef.current;
    const start = el?.selectionStart ?? f.body.length;
    const needsBreak = start > 0 && f.body[start - 1] !== '\n';
    insert(`${needsBreak ? '\n\n' : ''}${prefix}`, '\n', placeholder);
  };

  const pick = async (e, kind) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(kind);
    try {
      const img = await upload(file);
      if (kind === 'cover') setF((v) => ({ ...v, coverKey: img.key, cover: img.urls }));
      else line(`![${file.name.replace(/\.[^.]+$/, '')}](${img.urls.web})`, '');
    } catch (err) {
      toast.error(err.message || 'That picture couldn’t be uploaded.');
    } finally {
      setBusy(null);
    }
  };

  const save = useSubmit(async () => {
    const body = {
      title: f.title,
      excerpt: f.excerpt,
      body: f.body,
      category: f.category,
      authorName: f.authorName,
      coverKey: f.coverKey,
      coverAlt: f.coverAlt,
      isPublished: f.isPublished,
      publishAt: f.isPublished ? fromLagosInput(f.publishAt) : null,
    };
    const out = isNew
      ? await api('/admin/blog', { method: 'POST', body })
      : await api(`/admin/blog/${id}`, { method: 'PUT', body });
    qc.invalidateQueries({ queryKey: ['admin', 'blog'] });
    toast.success(
      out.state === 'live'
        ? 'Post published'
        : out.state === 'scheduled'
          ? 'Post scheduled'
          : 'Draft saved',
    );
    if (isNew) nav(`/admin/blog/${out.id}`, { replace: true });
    return out;
  });
  const err = save.fields;

  if (!isNew && post.isPending) return <Skeleton className="h-96" />;
  if (!isNew && post.isError)
    return <Callout tone="danger">{post.error?.message || 'We couldn’t load this post.'}</Callout>;
  const [label, tone] = POST_STATE[post.data?.state] || ['New', 'neutral'];

  return (
    <AdminPage
      title={isNew ? 'New post' : 'Edit post'}
      back={{ to: '/admin/blog', label: 'Blog' }}
      actions={
        <>
          {!isNew && (
            <Button
              variant="secondary"
              leftIcon={Trash2}
              onClick={() =>
                setAction({
                  title: 'Delete this post?',
                  body: `${post.data.title}. It comes off the website and the app straight away. This can’t be undone.`,
                  cta: 'Delete post',
                  tone: 'danger',
                  run: () => api(`/admin/blog/${id}`, { method: 'DELETE' }),
                })
              }
            >
              Delete
            </Button>
          )}
          <Button loading={save.pending} onClick={() => save.run()}>
            {f.isPublished
              ? isNew || post.data?.state === 'draft'
                ? 'Publish'
                : 'Save'
              : 'Save draft'}
          </Button>
        </>
      }
    >
      {save.error && !Object.keys(err).length && (
        <Callout tone="danger">{save.error.message}</Callout>
      )}
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-4">
          <Input
            label="Title"
            required
            maxLength={150}
            value={f.title}
            error={err.title}
            onChange={set('title')}
          />
          <TextArea
            label="Summary"
            required
            rows={2}
            maxLength={300}
            value={f.excerpt}
            error={err.excerpt}
            hint="One or two sentences shown on the blog list, in the app and in search results."
            onChange={set('excerpt')}
          />
          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Tabs
                label="Write or preview"
                value={tab}
                onChange={setTab}
                tabs={[
                  { value: 'write', label: 'Write' },
                  { value: 'preview', label: 'Preview' },
                ]}
              />
              <div className="flex flex-wrap gap-1" role="toolbar" aria-label="Formatting">
                {[
                  ['Heading', Heading2, () => line('## ', 'Heading')],
                  ['Bold', Bold, () => insert('**', '**', 'bold words')],
                  ['Link', Link2, () => insert('[', '](https://)', 'link words')],
                  ['Bulleted list', List, () => line('- ', 'Item')],
                  ['Numbered list', ListOrdered, () => line('1. ', 'Step')],
                  ['Highlighted note', Info, () => line('> ', 'Good to know')],
                ].map(([name, Icon, run]) => (
                  <Button
                    key={name}
                    size="sm"
                    variant="ghost"
                    aria-label={name}
                    title={name}
                    onClick={run}
                  >
                    <Icon className="h-4 w-4" aria-hidden />
                  </Button>
                ))}
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Add a picture"
                  title="Add a picture"
                  loading={busy === 'image'}
                  onClick={() => imageInput.current?.click()}
                >
                  <ImagePlus className="h-4 w-4" aria-hidden />
                </Button>
                <input
                  ref={imageInput}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  tabIndex={-1}
                  aria-hidden
                  data-testid="image-file"
                  onChange={(e) => pick(e, 'image')}
                />
              </div>
            </div>
            {tab === 'write' ? (
              <TextArea
                ref={bodyRef}
                label="Post text"
                required
                rows={18}
                maxLength={50000}
                value={f.body}
                error={err.body}
                inputClassName="font-mono text-[15px]"
                hint="Leave a blank line between paragraphs. “## ” starts a heading, “- ” a bullet point; use the buttons above for the rest."
                onChange={set('body')}
              />
            ) : (
              <div className="min-h-64 rounded-input border border-line p-5" aria-label="Preview">
                {f.body.trim() ? (
                  <PostBody body={f.body} />
                ) : (
                  <p className="text-muted">Nothing to preview yet.</p>
                )}
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <p className="font-medium">Status</p>
              <Badge tone={tone}>{label}</Badge>
            </div>
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-[15px] font-medium">Published</p>
                <p className="text-sm text-muted">Off keeps it as a draft only staff can see.</p>
              </div>
              <Toggle
                label="Published"
                checked={f.isPublished}
                onChange={(v) => setF((x) => ({ ...x, isPublished: v }))}
              />
            </div>
            {f.isPublished && (
              <Input
                label="Publish date and time"
                type="datetime-local"
                value={f.publishAt}
                error={err.publishAt}
                hint="Lagos time. Leave blank for now; a later time schedules the post."
                onChange={set('publishAt')}
              />
            )}
            {post.data?.state === 'live' && (
              <a
                href={`/blog/${post.data.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="block text-sm font-medium text-primary underline underline-offset-4 [overflow-wrap:anywhere]"
              >
                /blog/{post.data.slug}
              </a>
            )}
          </Card>

          <Card className="space-y-3">
            <p className="font-medium">Cover picture</p>
            {f.cover ? (
              <img
                src={f.cover.mobile}
                alt=""
                className="aspect-[16/9] w-full rounded-input border border-line object-cover"
              />
            ) : (
              <p className="text-sm text-muted">
                Optional. Shown on the blog, in the app and when the post is shared. A wide picture
                works best (at least 1200 × 675).
              </p>
            )}
            {err.coverKey && <p className="text-sm text-danger">{err.coverKey}</p>}
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                leftIcon={Upload}
                loading={busy === 'cover'}
                onClick={() => coverInput.current?.click()}
              >
                {f.cover ? 'Change picture' : 'Upload picture'}
              </Button>
              {f.cover && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setF((v) => ({ ...v, coverKey: null, cover: null, coverAlt: '' }))}
                >
                  Remove
                </Button>
              )}
            </div>
            <input
              ref={coverInput}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              data-testid="cover-file"
              onChange={(e) => pick(e, 'cover')}
            />
            {f.cover && (
              <Input
                label="Describe the picture"
                maxLength={200}
                value={f.coverAlt}
                error={err.coverAlt}
                hint="For people using screen readers, e.g. “A prepaid meter on a wall”."
                onChange={set('coverAlt')}
              />
            )}
          </Card>

          <Card className="space-y-4">
            <Input
              label="Category"
              maxLength={60}
              list="blog-categories"
              value={f.category}
              error={err.category}
              hint="Optional, e.g. News, Tips, Offers"
              onChange={set('category')}
            />
            <datalist id="blog-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            <Input
              label="Author"
              maxLength={100}
              value={f.authorName}
              error={err.authorName}
              placeholder="The Nine Energy team"
              onChange={set('authorName')}
            />
          </Card>
        </div>
      </div>
      <ActionModal
        action={action}
        onClose={() => setAction(null)}
        onDone={() => {
          qc.invalidateQueries({ queryKey: ['admin', 'blog'] });
          toast.success('Post deleted');
          nav('/admin/blog', { replace: true });
        }}
      />
    </AdminPage>
  );
}
