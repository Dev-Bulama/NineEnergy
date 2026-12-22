import { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { Button } from '../ui/index.js';
import {
  canPrompt,
  isIosSafari,
  isStandalone,
  onInstallChange,
  promptInstall,
} from '../../lib/install.js';

const DISMISSED = 'nine.installDismissed';

/** A small, dismissible card offering to install The Nine Energy on the home screen. */
export default function InstallApp() {
  const [, rerender] = useState(0);
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(DISMISSED) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => onInstallChange(() => rerender((n) => n + 1)), []);

  const ios = isIosSafari();
  if (hidden || isStandalone() || (!canPrompt() && !ios)) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISSED, '1');
    } catch {
      /* private mode: hide for this visit only */
    }
    setHidden(true);
  };

  return (
    <section
      aria-label="Install the app"
      className="flex items-start gap-3 rounded-input border border-primary/40 bg-primary/[0.07] p-4"
    >
      <img src="/brand/icon-192.png" alt="" className="h-11 w-11 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1">
        <p className="font-heading font-semibold">Get The Nine Energy app</p>
        {ios ? (
          <p className="mt-0.5 text-sm text-white/85">
            Tap <Share className="inline h-4 w-4 align-[-2px]" aria-label="Share" /> in Safari, then{' '}
            <span className="font-medium">Add to Home Screen</span>.
          </p>
        ) : (
          <>
            <p className="mt-0.5 text-sm text-white/85">
              Open it from your home screen, like any other app. It takes no space to speak of.
            </p>
            <Button
              size="sm"
              leftIcon={Download}
              className="mt-3"
              onClick={async () => {
                if (await promptInstall()) setHidden(true);
              }}
            >
              Install
            </Button>
          </>
        )}
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Not now"
        className="-m-1.5 rounded-input p-1.5 text-muted hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <X className="h-5 w-5" aria-hidden />
      </button>
    </section>
  );
}
