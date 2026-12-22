import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Cookie } from 'lucide-react';
import { Button } from './ui/index.js';
import { useT } from '../lib/i18n.jsx';
import { CONSENT_EVENT, readConsent, saveConsent } from '../lib/consent.js';
import { readScriptsNote } from '../lib/scripts.jsx';

/** Cookie banner: shown until the visitor chooses; reopened from "Cookie settings". */
export default function CookieConsent() {
  const { t } = useT();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(() => !readConsent());
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(CONSENT_EVENT, show);
    return () => window.removeEventListener(CONSENT_EVENT, show);
  }, []);
  if (!open || pathname.startsWith('/admin')) return null;

  const choose = (choice) => {
    const before = readConsent();
    saveConsent(choice);
    setOpen(false);
    // Scripts that need consent are added by the server: reload to load (or drop) them.
    if (readScriptsNote()?.consent && (before === 'all') !== (choice === 'all'))
      window.location.reload();
  };

  return (
    <section
      role="region"
      aria-labelledby="consent-title"
      className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-2xl rounded-2xl border border-line bg-surface-2 p-5 shadow-2xl sm:inset-x-6 sm:bottom-6"
    >
      <div className="flex items-start gap-3">
        <Cookie className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 space-y-3">
          <h2 id="consent-title" className="font-heading text-base font-semibold">
            {t('consent.title')}
          </h2>
          <p className="text-sm text-muted">
            {t('consent.body')}{' '}
            <Link to="/privacy" className="text-primary underline">
              {t('consent.privacy')}
            </Link>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => choose('essential')}>
              {t('consent.essential')}
            </Button>
            <Button size="sm" onClick={() => choose('all')}>
              {t('consent.all')}
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
