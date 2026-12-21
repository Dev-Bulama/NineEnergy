import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Callout } from '../../components/ui/index.js';
import { PasswordInput } from '../../components/auth/fields.jsx';
import { AuthHeading } from '../../components/auth/AuthLayout.jsx';
import { api } from '../../lib/api.js';
import { useSubmit } from '../../lib/useSubmit.js';
import { useToast } from '../../components/ui/index.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

export default function ResetPassword() {
  useDocumentMeta('Reset password | The Nine Energy');
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const navigate = useNavigate();
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const submit = useSubmit(async (e) => {
    e.preventDefault();
    if (password !== confirm) {
      const err = new Error('Passwords don’t match.');
      err.fields = { confirm: 'Passwords don’t match' };
      throw err;
    }
    await api('/auth/password/reset', { method: 'POST', body: { token, password } });
    toast.success('Password updated. Sign in with your new password.');
    navigate('/login', { replace: true });
  });

  if (!token) {
    return (
      <>
        <AuthHeading
          title="Reset link missing"
          subtitle="Open the link from your email again, or request a new one."
        />
        <Button as={Link} to="/forgot-password" fullWidth size="lg">
          Request a new link
        </Button>
      </>
    );
  }
  const invalid = submit.error?.code === 'RESET_INVALID';
  return (
    <>
      <AuthHeading title="Choose a new password" subtitle="You’ll be signed out of all devices." />
      {submit.error && !submit.fields.confirm && !submit.fields.password && (
        <Callout tone="danger" className="mb-6">
          {submit.error.message}{' '}
          {invalid && (
            <Link to="/forgot-password" className="font-semibold text-primary underline">
              Request a new link
            </Link>
          )}
        </Callout>
      )}
      <form onSubmit={submit.run} noValidate className="space-y-5">
        <PasswordInput
          label="New password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={submit.fields.password}
          hint="At least 8 characters, with a letter and a number."
          required
          autoFocus
        />
        <PasswordInput
          label="Confirm password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          error={submit.fields.confirm}
          required
        />
        <Button type="submit" size="lg" fullWidth loading={submit.pending}>
          Update password
        </Button>
      </form>
    </>
  );
}
