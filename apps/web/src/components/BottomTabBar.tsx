import { Home, CalendarDays, ShoppingBasket, ChartLine, User } from 'lucide-react';
import { NavLink } from 'react-router-dom';

interface Tab {
  to: string;
  label: string;
  icon: typeof Home;
}

const tabs: Tab[] = [
  { to: '/', label: 'Home', icon: Home },
  { to: '/plan', label: 'Plan', icon: CalendarDays },
  { to: '/grocery', label: 'Grocery', icon: ShoppingBasket },
  { to: '/progress', label: 'Progress', icon: ChartLine },
  { to: '/profile', label: 'Profile', icon: User },
];

export function BottomTabBar() {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-[390px] px-3 pb-3">
      <nav
        aria-label="Primary"
        className="pointer-events-auto grid grid-cols-5 rounded-2xl border border-line bg-card px-1 py-2"
      >
        {tabs.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `flex min-h-12 flex-col items-center justify-center gap-0.5 text-xs ${
                isActive ? 'font-extrabold text-primary' : 'font-semibold text-ink-soft'
              }`
            }
          >
            <Icon size={24} strokeWidth={2} aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
