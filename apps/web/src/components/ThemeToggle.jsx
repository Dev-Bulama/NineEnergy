import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../lib/theme.js';
import { cn } from '../lib/cn.js';

/** Sun/moon button that switches the whole site between light and dark. */
export default function ThemeToggle({ className }) {
  const { theme, toggle } = useTheme();
  const light = theme === 'light';
  return (
    <button
      type="button"
      onClick={toggle}
      className={cn(
        'grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-white/5',
        className,
      )}
      aria-label={light ? 'Switch to dark mode' : 'Switch to light mode'}
      title={light ? 'Dark mode' : 'Light mode'}
    >
      {light ? <Moon className="h-6 w-6" aria-hidden /> : <Sun className="h-6 w-6" aria-hidden />}
    </button>
  );
}
