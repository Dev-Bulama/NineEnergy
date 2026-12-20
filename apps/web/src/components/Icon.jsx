import {
  Zap,
  Globe,
  Phone,
  Flame,
  Droplet,
  LayoutGrid,
  Tv,
  GraduationCap,
  Shield,
  ShieldCheck,
  Headphones,
  ThumbsUp,
  User,
  CreditCard,
  CheckCircle2,
  Timer,
  Lock,
  Handshake,
  Star,
  Fuel,
  Users,
  HelpCircle,
} from 'lucide-react';

/** CMS content stores icon names as strings; map them to lucide components. */
export const ICONS = {
  zap: Zap,
  globe: Globe,
  phone: Phone,
  flame: Flame,
  droplet: Droplet,
  grid: LayoutGrid,
  tv: Tv,
  'graduation-cap': GraduationCap,
  shield: Shield,
  'shield-check': ShieldCheck,
  headphones: Headphones,
  'thumbs-up': ThumbsUp,
  user: User,
  'credit-card': CreditCard,
  'check-circle': CheckCircle2,
  timer: Timer,
  lock: Lock,
  handshake: Handshake,
  star: Star,
  fuel: Fuel,
  users: Users,
};

export function iconFor(name) {
  return ICONS[name] || HelpCircle;
}

export default function Icon({ name, ...props }) {
  const C = iconFor(name);
  return <C aria-hidden {...props} />;
}
