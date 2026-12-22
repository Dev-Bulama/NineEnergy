import { Link } from 'react-router-dom';
import { Mail, Phone, MessageCircle, MapPin } from 'lucide-react';
import BrandLogo from '../BrandLogo.jsx';
import { useBlocks, useBootstrap } from '../../lib/queries.js';
import { useT } from '../../lib/i18n.jsx';
import { openConsentSettings } from '../../lib/consent.js';

export default function Footer() {
  const { data: footer } = useBlocks('footer');
  const { data: boot } = useBootstrap();
  const { t } = useT();
  const contact = boot?.site?.contact || {};
  const social = Object.entries(boot?.site?.social || {}).filter(([, url]) => url);
  const links = footer?.links;

  return (
    <footer className="mt-20 border-t border-line bg-surface-1/60">
      <div className="mx-auto grid max-w-[1440px] gap-10 px-4 py-12 sm:px-6 md:grid-cols-2 lg:grid-cols-5 lg:px-12 xl:px-20">
        <div className="lg:col-span-2">
          <BrandLogo />
          <p className="mt-4 max-w-sm text-sm text-muted">
            Electricity, data, airtime, gas, oil and more, quickly, securely and at the best rates.
          </p>
          {links?.note && <p className="mt-3 font-script text-2xl text-primary">{links.note}</p>}
          <ul className="mt-5 space-y-2 text-sm">
            {contact.email && (
              <li className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-primary" aria-hidden />
                <a href={`mailto:${contact.email}`} className="hover:text-primary">
                  {contact.email}
                </a>
              </li>
            )}
            {contact.phone && (
              <li className="flex items-center gap-2">
                <Phone className="h-4 w-4 text-primary" aria-hidden />
                <a href={`tel:${contact.phone}`} className="hover:text-primary">
                  {contact.phone}
                </a>
              </li>
            )}
            {contact.whatsapp && (
              <li className="flex items-center gap-2">
                <MessageCircle className="h-4 w-4 text-primary" aria-hidden />
                <a
                  href={`https://wa.me/${contact.whatsapp.replace(/\D/g, '')}`}
                  className="hover:text-primary"
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  WhatsApp
                </a>
              </li>
            )}
            {contact.address && (
              <li className="flex items-center gap-2 text-muted">
                <MapPin className="h-4 w-4 text-primary" aria-hidden /> {contact.address}
              </li>
            )}
          </ul>
        </div>
        {(links?.columns || []).map((col) => (
          <nav key={col.title} aria-label={col.title}>
            <h2 className="font-heading text-sm font-semibold uppercase tracking-wider text-white">
              {col.title}
            </h2>
            <ul className="mt-4 space-y-2.5 text-sm text-muted">
              {col.links.map((l) => (
                <li key={l.href}>
                  <Link to={l.href} className="hover:text-primary">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-line">
        <div className="mx-auto flex max-w-[1440px] flex-col items-center justify-between gap-3 px-4 py-5 text-xs text-muted sm:flex-row sm:px-6 lg:px-12 xl:px-20">
          <p>© {new Date().getFullYear()} The Nine Energy. All rights reserved.</p>
          <button
            type="button"
            onClick={openConsentSettings}
            className="underline hover:text-primary"
          >
            {t('consent.settings')}
          </button>
          {social.length > 0 && (
            <ul className="flex gap-4">
              {social.map(([name, url]) => (
                <li key={name}>
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="capitalize hover:text-primary"
                  >
                    {name}
                  </a>
                </li>
              ))}
            </ul>
          )}
          <p>Oil • Gas • Electricity</p>
        </div>
      </div>
    </footer>
  );
}
