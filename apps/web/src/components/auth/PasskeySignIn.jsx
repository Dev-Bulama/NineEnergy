import { useEffect, useState } from 'react';
import { Fingerprint } from 'lucide-react';
import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
import { Button, Callout } from '../ui/index.js';
import { api } from '../../lib/api.js';
import { useSubmit } from '../../lib/useSubmit.js';

/** Cancelled or timed out in the browser's own prompt: not an error worth showing. */
export const cancelled = (err) => err?.name === 'NotAllowedError' || err?.name === 'AbortError';

/** Why the browser's passkey prompt failed, in words a customer can act on. */
export function passkeyProblem(err) {
  if (err?.name === 'SecurityError')
    return 'Fingerprint sign-in isn’t available on this web address yet. Sign in with your password.';
  if (err?.name === 'NotSupportedError')
    return 'This browser can’t use fingerprint sign-in. Try Chrome, or sign in with your password.';
  return 'No fingerprint sign-in is set up for this account on this device. Sign in with your password, then turn it on in Settings › Security.';
}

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
      throw new Error(passkeyProblem(err));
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
