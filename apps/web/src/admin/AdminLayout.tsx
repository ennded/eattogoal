import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { ChefHat, ShoppingBasket, Wheat } from 'lucide-react';
import { clearAdminKey, getAdminKey, setAdminKey } from './lib/adminApi';

const NAV_ITEMS = [
  { to: '/admin/foods', label: 'Foods', icon: Wheat },
  { to: '/admin/recipes', label: 'Recipes', icon: ChefHat },
  { to: '/admin/grocery-items', label: 'Grocery items', icon: ShoppingBasket },
];

export function AdminLayout() {
  const [adminKey, setAdminKeyState] = useState(getAdminKey());

  function handleKeyChange(value: string) {
    setAdminKeyState(value);
    setAdminKey(value);
  }

  function handleClearKey() {
    clearAdminKey();
    setAdminKeyState('');
  }

  return (
    <div className="flex min-h-screen bg-page">
      <aside className="flex w-[248px] flex-none flex-col gap-7 border-r border-line bg-card p-4">
        <div className="flex items-center gap-2.5 px-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-primary text-white">
            E
          </div>
          <span className="text-lg font-extrabold text-ink">Eat2Goal admin</span>
        </div>

        <nav className="flex flex-col gap-1">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold ${
                  isActive ? 'bg-primary-tint text-primary' : 'text-ink-soft'
                }`
              }
            >
              <Icon size={20} />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto flex flex-col gap-2 rounded-2xl bg-page p-3.5">
          <label className="text-xs font-semibold text-ink-soft" htmlFor="admin-api-key">
            Admin key
          </label>
          <input
            id="admin-api-key"
            type="password"
            value={adminKey}
            onChange={(event) => handleKeyChange(event.target.value)}
            placeholder="Paste the admin API key"
            className="w-full rounded-lg border border-line bg-card px-2.5 py-2 text-sm text-ink"
          />
          {/* TODO Feature 4: remove this key entry once real admin login exists. */}
          <button
            type="button"
            onClick={handleClearKey}
            disabled={!adminKey}
            className="self-start text-xs font-semibold text-danger disabled:text-ink-soft disabled:opacity-60"
          >
            Clear key
          </button>
        </div>
      </aside>

      <main className="min-w-0 flex-1 p-8">
        <Outlet context={{ adminKey } satisfies AdminOutletContext} />
      </main>
    </div>
  );
}

export interface AdminOutletContext {
  adminKey: string;
}
