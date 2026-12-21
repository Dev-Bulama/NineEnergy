import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, MailCheck } from 'lucide-react';
import { Button, Input, Callout } from '../../components/ui/index.js';
import { AuthHeading } from '../../components/auth/AuthLayout.jsx';
import { api } from '../../lib/api.js';
import { useSubmit } from '../../lib/useSubmit.js';
import { useDocumentMeta } from '../../lib/useDocumentTitle.js';

export default function ForgotPassword() {
  useDocumentMeta('Forgot password | The Nine Energy');
  const [email, setEmail] = useState('');
  const [done, setDone] = useState(false);
  const submit = useSubmit(async (e) => {
    e.preventDefault();
    await api('/auth/password/forgot', { method: 'POST', body: { email } });
    setDone(true);
  });

  if (done) {
    return (
      <div className="text-center">
        <span className="mx-auto mb-6 grid h-16 w-16 place-items-center rounded-full bg-primary/15 text-primary">
          <MailCheck className="h-8 w-8" aria-hidden />
        </span>
        <AuthHeading
          title="Check your email"
          subtitle={`If an account exists for ${email}, we’ve sent a link to reset your password. It’s valid for 30 minutes.`}
        />
        <Button as={Link} to="/login" variant="secondary" fullWidth size="lg">
          Back to sign in
        </Button>
      </div>
    );
  }
  return (
    <>
      <AuthHeading
        title="Forgot your password?"
        subtitle="Enter the email on your account and we’ll send you a reset link."
      />
      {submit.error && (
        <Callout tone="danger" className="mb-6">
          {submit.error.message}
        </Callout>
      )}
      <form onSubmit={submit.run} noValidate className="space-y-5">
        <Input
          label="Email address"
          type="email"
          leftIcon={Mail}
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={submit.fields.email}
          required
          autoFocus
        />
        <Button type="submit" size="lg" fullWidth loading={submit.pending}>
          Send reset link
        </Button>
      </form>
      <p className="mt-8 text-center text-[15px] text-muted">
        Remembered it?{' '}
        <Link to="/login" className="font-semibold text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </>
  );
}
