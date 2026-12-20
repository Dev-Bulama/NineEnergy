import { Link } from 'react-router-dom';
import { UserPlus } from 'lucide-react';
import { Button, EmptyState } from '../../components/ui/index.js';

/** Temporary target for Login / Sign Up until Stage 3 ships accounts. */
export default function AuthSoon({ mode = 'login' }) {
  return (
    <div className="mx-auto max-w-xl px-4 py-20">
      <EmptyState
        icon={UserPlus}
        title={mode === 'login' ? 'Login is coming soon' : 'Sign up is coming soon'}
        description="Accounts are being set up. In the meantime, explore our services or contact us."
        action={
          <Button as={Link} to="/services">
            Explore services
          </Button>
        }
      />
    </div>
  );
}
