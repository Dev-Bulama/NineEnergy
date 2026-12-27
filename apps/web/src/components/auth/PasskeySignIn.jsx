import { useEffect, useState } from 'react';
import { Fingerprint } from 'lucide-react';
import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
import { Button, Callout } from '../ui/index.js';
import { api } from '../../lib/api.js';
import { useSubmit } from '../../lib/useSubmit.js';

/** Cancelled or timed out in the browser's own prompt: not an error worth showing. */
export const cancelled = (err) => err?.name === 'NotAllowedError' || err?.name === 'AbortError';

/**
 * "Sign in with fingerprint or face": a passkey saved on this device (or the phone nearby).
 * Shown only where the browser supports passkeys.
 */
export default function PasskeySignIn({ remember, onSignedIn, onMfa }) {
  const [supported, setSupported] = useState(false);
  useEffect(() => setSupported(browserSupportsWebAuthn()), []);
  const submit = useSubmit(async () => {
    const options = await api('/auth/passkey/options', { method: 'POST' });
    let response;
    try {
      response = await startAuthentication({ optionsJSON: options });
    } catch (err) {
      if (cancelled(err)) return null;
      throw new Error('This browser couldn’t use a passkey. Sign in with your password instead.');
    }
    const res = await api('/auth/passkey/login', { method: 'POST', body: { response, remember } });
    if (res.mfaRequired) onMfa(res);
    else await onSignedIn(res.user);
    return res;
  });
  if (!supported) return null;
  return (
    <div className="space-y-3">
      {submit.error && <Callout tone="danger">{submit.error.message}</Callout>}
      <Button
        type="button"
        variant="secondary"
        size="lg"
        fullWidth
        leftIcon={Fingerprint}
        loading={submit.pending}
        onClick={() => submit.run()}
      >
        Use fingerprint or face
      </Button>
    </div>
  );
}
