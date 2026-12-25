import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Paperclip, Send } from 'lucide-react';
import { Button, Callout, Card, Input } from '../ui/index.js';
import { TextArea } from '../admin/kit.jsx';
import { Checkbox } from '../auth/fields.jsx';
import { api } from '../../lib/api.js';
import { useSubmit } from '../../lib/useSubmit.js';

const MAX = 5_000_000;
const EMPTY = {
  fullName: '',
  email: '',
  phone: '',
  location: '',
  link: '',
  coverLetter: '',
  consent: false,
  website: '',
};

const toBase64 = (file) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(new Error('We couldn’t read that file.'));
    r.readAsDataURL(file);
  });

/** Apply for a role on the site: details and a PDF CV, stored privately for the hiring team. */
export default function ApplicationForm({ job }) {
  const [f, setF] = useState(EMPTY);
  const [file, setFile] = useState(null);
  const [fileError, setFileError] = useState('');
  const [done, setDone] = useState(null);
  const fileRef = useRef(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = useSubmit(async () => {
    if (!file) {
      setFileError('Attach your CV as a PDF.');
      return;
    }
    const out = await api(`/careers/${job.slug}/apply`, {
      method: 'POST',
      body: {
        ...f,
        location: f.location || null,
        link: f.link || null,
        coverLetter: f.coverLetter || null,
        cv: { name: file.name, content: await toBase64(file) },
        website: f.website || undefined,
      },
    });
    setDone(out.message);
  });
  const err = submit.fields;

  if (done)
    return (
      <Card id="apply" className="scroll-mt-24">
        <div className="flex items-start gap-3" role="status">
          <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-success" aria-hidden />
          <div>
            <p className="font-heading text-lg font-semibold">Application sent</p>
            <p className="mt-1 text-muted">{done} We’ve emailed you a copy for your records.</p>
          </div>
        </div>
      </Card>
    );

  return (
    <Card id="apply" className="scroll-mt-24">
      <h2 className="font-heading text-2xl font-semibold">Apply for {job.title}</h2>
      <p className="mt-1 text-[15px] text-muted">It takes about three minutes.</p>
      <form
        className="mt-5 grid gap-4 sm:grid-cols-2"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit.run();
        }}
      >
        {submit.error && !Object.keys(err).length && (
          <Callout tone="danger" className="sm:col-span-2">
            {submit.error.message}
          </Callout>
        )}
        <Input
          label="Full name"
          required
          autoComplete="name"
          maxLength={150}
          value={f.fullName}
          error={err.fullName}
          onChange={set('fullName')}
        />
        <Input
          label="Email"
          type="email"
          required
          autoComplete="email"
          maxLength={190}
          value={f.email}
          error={err.email}
          onChange={set('email')}
        />
        <Input
          label="Phone number"
          type="tel"
          required
          autoComplete="tel"
          maxLength={20}
          value={f.phone}
          error={err.phone}
          onChange={set('phone')}
        />
        <Input
          label="Where you live"
          autoComplete="address-level2"
          maxLength={120}
          value={f.location}
          error={err.location}
          hint="City and state"
          onChange={set('location')}
        />
        <Input
          label="LinkedIn or portfolio (optional)"
          type="url"
          maxLength={500}
          className="sm:col-span-2"
          placeholder="https://"
          value={f.link}
          error={err.link}
          onChange={set('link')}
        />
        <TextArea
          label="Why this role? (optional)"
          rows={5}
          maxLength={5000}
          className="sm:col-span-2"
          value={f.coverLetter}
          error={err.coverLetter}
          onChange={set('coverLetter')}
        />
        <div className="sm:col-span-2">
          <p className="text-[15px] font-medium">
            CV <span className="text-danger">*</span>
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="secondary"
              leftIcon={Paperclip}
              onClick={() => fileRef.current?.click()}
            >
              {file ? 'Change file' : 'Attach CV (PDF)'}
            </Button>
            <span className="min-w-0 truncate text-sm text-muted" data-testid="cv-name">
              {file ? file.name : 'PDF, up to 5 MB'}
            </span>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf,.pdf"
            className="sr-only"
            aria-label="CV file (PDF)"
            onChange={(e) => {
              const picked = e.target.files?.[0];
              setFileError('');
              if (!picked) return;
              if (picked.size > MAX) return setFileError('Your CV can be up to 5 MB.');
              if (!/pdf$/i.test(picked.type) && !/\.pdf$/i.test(picked.name))
                return setFileError('Attach your CV as a PDF.');
              setFile(picked);
            }}
          />
          {(fileError || err.cv) && (
            <p className="mt-1.5 text-sm text-danger" role="alert">
              {fileError || err.cv}
            </p>
          )}
        </div>
        {/* Honeypot: hidden from people, filled by bots. */}
        <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label>
            Website
            <input tabIndex={-1} autoComplete="off" value={f.website} onChange={set('website')} />
          </label>
        </div>
        <Checkbox
          className="sm:col-span-2"
          checked={f.consent}
          onChange={(v) => setF({ ...f, consent: v })}
          error={err.consent}
        >
          I agree that The Nine Energy may keep my application and CV to consider me for this role,
          as set out in the{' '}
          <Link
            to="/privacy"
            target="_blank"
            className="font-medium text-primary underline-offset-2 hover:underline"
          >
            Privacy Policy
          </Link>
          .
        </Checkbox>
        <div className="sm:col-span-2">
          <Button type="submit" leftIcon={Send} loading={submit.pending} disabled={!f.consent}>
            Send application
          </Button>
        </div>
      </form>
    </Card>
  );
}
