import { NavLink, Outlet } from 'react-router-dom';
import { ChefHat, IndianRupee, ShoppingBasket, Wheat } from 'lucide-react';

const NAV_ITEMS = [
  { to: '/admin/foods', label: 'Foods', icon: Wheat },
  { to: '/admin/recipes', label: 'Recipes', icon: ChefHat },
  { to: '/admin/grocery-items', label: 'Grocery items', icon: ShoppingBasket },
  { to: '/admin/prices', label: 'Prices', icon: IndianRupee },
];

export function AdminLayout() {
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
      </aside>

      <main className="min-w-0 flex-1 p-8">
        <Outlet />
      </main>
    </div>
  );
}
