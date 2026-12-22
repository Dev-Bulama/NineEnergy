import { useState } from 'react';
import { Mail, Phone, MessageCircle, Clock, Send, CheckCircle2 } from 'lucide-react';
import { contactSchema } from '@nine/shared/schemas/contact';
import PageHeader from '../../components/public/PageHeader.jsx';
import { Button, Card, Input, Callout } from '../../components/ui/index.js';
import { api } from '../../lib/api.js';
import { useBootstrap } from '../../lib/queries.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

const EMPTY = { name: '', email: '', phone: '', subject: '', message: '', website: '' };

export default function Contact() {
  const { data: boot } = useBootstrap();
  const contact = boot?.site?.contact || {};
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState('idle'); // idle | sending | sent | error
  const [serverMsg, setServerMsg] = useState('');
  useDocumentMeta('Contact Us | The Nine Energy');

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function onSubmit(e) {
    e.preventDefault();
    const parsed = contactSchema.safeParse(form);
    if (!parsed.success) {
      const fe = {};
      for (const issue of parsed.error.issues) fe[issue.path[0]] ??= issue.message;
      setErrors(fe);
      return;
    }
    setErrors({});
    setStatus('sending');
    try {
      const res = await api('/contact', { method: 'POST', body: parsed.data });
      setServerMsg(res.message);
      setStatus('sent');
      setForm(EMPTY);
    } catch (err) {
      setServerMsg(err.message);
      setStatus('error');
    }
  }

  const channels = [
    contact.email && {
      icon: Mail,
      label: 'Email',
      value: contact.email,
      href: `mailto:${contact.email}`,
    },
    contact.phone && {
      icon: Phone,
      label: 'Phone',
      value: contact.phone,
      href: `tel:${contact.phone}`,
    },
    contact.whatsapp && {
      icon: MessageCircle,
      label: 'WhatsApp',
      value: contact.whatsapp,
      href: `https://wa.me/${contact.whatsapp.replace(/\D/g, '')}`,
    },
    contact.hours && { icon: Clock, label: 'Hours', value: contact.hours },
  ].filter(Boolean);

  return (
    <>
      <PageHeader
        eyebrow="Contact"
        title="We’re here to help"
        subtitle="Questions about a payment, a token or a delivery? Send us a message and our team will respond quickly."
      />
      <section className="mx-auto grid max-w-[1440px] gap-6 px-4 [&>*]:min-w-0 py-12 sm:px-6 lg:grid-cols-[1fr,380px] lg:px-12 xl:px-20">
        <Card>
          {status === 'sent' ? (
            <div className="flex flex-col items-center gap-4 py-10 text-center" role="status">
              <CheckCircle2 className="h-16 w-16 text-success" aria-hidden />
              <h2 className="font-heading text-2xl font-semibold">Message sent</h2>
              <p className="text-white/85">{serverMsg}</p>
              <Button variant="secondary" onClick={() => setStatus('idle')}>
                Send another message
              </Button>
            </div>
          ) : (
            <form
              noValidate
              onSubmit={onSubmit}
              className="grid gap-5 sm:grid-cols-2"
              aria-label="Contact form"
            >
              <Input
                label="Full name"
                required
                autoComplete="name"
                value={form.name}
                onChange={set('name')}
                error={errors.name}
              />
              <Input
                label="Email"
                type="email"
                required
                autoComplete="email"
                value={form.email}
                onChange={set('email')}
                error={errors.email}
              />
              <Input
                label="Phone (optional)"
                type="tel"
                autoComplete="tel"
                value={form.phone}
                onChange={set('phone')}
                error={errors.phone}
              />
              <Input
                label="Subject"
                required
                value={form.subject}
                onChange={set('subject')}
                error={errors.subject}
              />
              <div className="flex flex-col gap-2 sm:col-span-2">
                <label htmlFor="contact-message" className="font-heading text-[15px] font-medium">
                  Message{' '}
                  <span className="text-flame" aria-hidden>
                    *
                  </span>
                </label>
                <textarea
                  id="contact-message"
                  required
                  rows={6}
                  value={form.message}
                  onChange={set('message')}
                  aria-invalid={errors.message ? true : undefined}
                  aria-describedby={errors.message ? 'contact-message-error' : undefined}
                  className={`rounded-input border bg-surface-2 p-4 text-[17px] focus:outline-none focus:ring-2 focus:ring-primary/70 ${errors.message ? 'border-danger' : 'border-line'}`}
                />
                {errors.message && (
                  <p id="contact-message-error" role="alert" className="text-sm text-danger">
                    {errors.message}
                  </p>
                )}
              </div>
              {/* honeypot (hidden from people and assistive tech) */}
              <input
                type="text"
                name="website"
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                className="hidden"
                value={form.website}
                onChange={set('website')}
              />
              {status === 'error' && (
                <Callout tone="danger" className="sm:col-span-2">
                  {serverMsg}
                </Callout>
              )}
              <Button
                type="submit"
                size="lg"
                loading={status === 'sending'}
                rightIcon={Send}
                className="sm:col-span-2 sm:justify-self-start"
              >
                Send message
              </Button>
            </form>
          )}
        </Card>
        <Card>
          <h2 className="font-heading text-xl font-semibold">Other ways to reach us</h2>
          <ul className="mt-5 space-y-5">
            {channels.map((c) => (
              <li key={c.label} className="flex items-start gap-4">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary/10">
                  <c.icon className="h-5 w-5 text-primary" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="text-sm text-muted">{c.label}</p>
                  {c.href ? (
                    <a
                      href={c.href}
                      className="break-words font-medium [overflow-wrap:anywhere] hover:text-primary"
                    >
                      {c.value}
                    </a>
                  ) : (
                    <p className="font-medium">{c.value}</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </section>
    </>
  );
}
