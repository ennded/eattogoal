import { Home, CalendarDays, ShoppingCart, TrendingUp, User } from 'lucide-react';
import { NavLink } from 'react-router-dom';

interface Tab {
  to: string;
  label: string;
  icon: typeof Home;
}

const tabs: Tab[] = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/plan', label: 'Plan', icon: CalendarDays },
  { to: '/grocery', label: 'Grocery', icon: ShoppingCart },
  { to: '/progress', label: 'Progress', icon: TrendingUp },
  { to: '/profile', label: 'Profile', icon: User },
];

export function BottomTabBar() {
  return (
    <nav
      aria-label="Primary"
      className="fixed bottom-0 left-0 right-0 mx-auto flex h-16 w-full max-w-[480px] items-stretch border-t border-line bg-card"
    >
      {tabs.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === '/'}
          className={({ isActive }) =>
            `flex min-h-[44px] flex-1 flex-col items-center justify-center gap-1 text-xs font-medium ${
              isActive ? 'text-primary' : 'text-ink-soft'
            }`
          }
        >
          <Icon size={22} aria-hidden="true" />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}
