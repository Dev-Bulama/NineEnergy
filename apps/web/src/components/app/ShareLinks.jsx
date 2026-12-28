import { Mail, MessageSquare, Share2 } from 'lucide-react';

/**
 * Share buttons for a referral or marketer link. WhatsApp opens its chat picker, where several
 * chats can be ticked at once (or posted to Status). "More" uses the phone's own share sheet.
 */
export function shareTargets(text, url, subject = 'Join me on The Nine Energy') {
  const msg = `${text} ${url}`;
  const e = encodeURIComponent;
  return [
    { key: 'whatsapp', label: 'WhatsApp', href: `https://wa.me/?text=${e(msg)}`, color: '#25D366' },
    {
      key: 'facebook',
      label: 'Facebook',
      href: `https://www.facebook.com/sharer/sharer.php?u=${e(url)}`,
      color: '#1877F2',
    },
    {
      key: 'x',
      label: 'X',
      href: `https://x.com/intent/post?text=${e(text)}&url=${e(url)}`,
      color: '#FFFFFF',
    },
    {
      key: 'telegram',
      label: 'Telegram',
      href: `https://t.me/share/url?url=${e(url)}&text=${e(text)}`,
      color: '#26A5E4',
    },
    {
      key: 'linkedin',
      label: 'LinkedIn',
      href: `https://www.linkedin.com/sharing/share-offsite/?url=${e(url)}`,
      color: '#0A66C2',
    },
    { key: 'sms', label: 'Text message', href: `sms:?&body=${e(msg)}`, icon: MessageSquare },
    {
      key: 'email',
      label: 'Email',
      href: `mailto:?subject=${e(subject)}&body=${e(msg)}`,
      icon: Mail,
    },
  ];
}

export function ShareLinks({ text, url, onCopy, subject }) {
  const more = async () => {
    try {
      await navigator.share({ title: 'The Nine Energy', text, url });
    } catch {
      /* dismissed */
    }
  };
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted" id="share-h">
        Share to
      </p>
      <ul className="flex flex-wrap gap-2" aria-labelledby="share-h">
        {shareTargets(text, url, subject).map((t) => (
          <li key={t.key}>
            <a
              href={t.href}
              target={t.href.startsWith('http') ? '_blank' : undefined}
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-surface-2 px-4 py-2 text-sm font-medium hover:border-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              {t.icon ? (
                <t.icon className="h-4 w-4" aria-hidden />
              ) : (
                <span
                  aria-hidden
                  className="h-3 w-3 rounded-full ring-1 ring-line"
                  style={{ backgroundColor: t.color }}
                />
              )}
              {t.label}
            </a>
          </li>
        ))}
        {typeof navigator !== 'undefined' && navigator.share ? (
          <li>
            <button
              type="button"
              onClick={more}
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-surface-2 px-4 py-2 text-sm font-medium hover:border-primary"
            >
              <Share2 className="h-4 w-4" aria-hidden />
              More
            </button>
          </li>
        ) : (
          <li>
            <button
              type="button"
              onClick={() => onCopy(`${text} ${url}`)}
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-surface-2 px-4 py-2 text-sm font-medium hover:border-primary"
            >
              <Share2 className="h-4 w-4" aria-hidden />
              Copy message
            </button>
          </li>
        )}
      </ul>
      <p className="text-xs text-muted">
        On WhatsApp you can tick several chats at once, or post it to your Status.
      </p>
    </div>
  );
}
