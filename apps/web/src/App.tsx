import { Navigate, Route, Routes } from 'react-router-dom';
import { BottomTabBar } from './components/BottomTabBar';
import { Home } from './pages/Home';
import { Plan } from './pages/Plan';
import { Grocery } from './pages/Grocery';
import { Progress } from './pages/Progress';
import { Profile } from './pages/Profile';
import { NotFound } from './pages/NotFound';
import { AdminLayout } from './admin/AdminLayout';
import { AdminFoodsPage } from './admin/pages/AdminFoodsPage';
import { AdminRecipesPage } from './admin/pages/AdminRecipesPage';
import { AdminGroceryItemsPage } from './admin/pages/AdminGroceryItemsPage';

export default function App() {
  return (
    <Routes>
      <Route path="/admin" element={<AdminLayout />}>
        <Route index element={<Navigate to="/admin/foods" replace />} />
        <Route path="foods" element={<AdminFoodsPage />} />
        <Route path="recipes" element={<AdminRecipesPage />} />
        <Route path="grocery-items" element={<AdminGroceryItemsPage />} />
      </Route>
      <Route
        path="*"
        element={
          <div className="mx-auto flex min-h-screen w-full max-w-[480px] flex-col bg-page pb-16">
            <main className="flex-1">
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/plan" element={<Plan />} />
                <Route path="/grocery" element={<Grocery />} />
                <Route path="/progress" element={<Progress />} />
                <Route path="/profile" element={<Profile />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </main>
            <BottomTabBar />
          </div>
        }
      />
    </Routes>
  );
}
