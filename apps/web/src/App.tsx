import { Navigate, Route, Routes } from 'react-router-dom';
import { BottomTabBar } from './components/BottomTabBar';
import { PhoneShell } from './components/PhoneShell';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Home } from './pages/Home';
import { Plan } from './pages/Plan';
import { Grocery } from './pages/Grocery';
import { Progress } from './pages/Progress';
import { Profile } from './pages/Profile';
import { NotFound } from './pages/NotFound';
import { GoalsPage } from './pages/GoalsPage';
import { DeleteAccountPage } from './pages/DeleteAccountPage';
import { StartPage } from './pages/StartPage';
import { LoginPage } from './pages/LoginPage';
import { OtpVerifyPage } from './pages/OtpVerifyPage';
import { PrivacyPage } from './pages/legal/PrivacyPage';
import { TermsPage } from './pages/legal/TermsPage';
import { AdminLayout } from './admin/AdminLayout';
import { AdminFoodsPage } from './admin/pages/AdminFoodsPage';
import { AdminRecipesPage } from './admin/pages/AdminRecipesPage';
import { AdminGroceryItemsPage } from './admin/pages/AdminGroceryItemsPage';
import { AdminPricesPage } from './admin/pages/AdminPricesPage';
import { AboutYouFlow } from './pages/about-you/AboutYouFlow';
import { DoctorScreen } from './pages/about-you/DoctorScreen';
import { TargetsScreen } from './pages/about-you/TargetsScreen';

export default function App() {
  return (
    <Routes>
      <Route
        path="/admin"
        element={
          <ProtectedRoute requireAdmin>
            <AdminLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/admin/foods" replace />} />
        <Route path="foods" element={<AdminFoodsPage />} />
        <Route path="recipes" element={<AdminRecipesPage />} />
        <Route path="grocery-items" element={<AdminGroceryItemsPage />} />
        <Route path="prices" element={<AdminPricesPage />} />
      </Route>

      <Route path="/goals" element={<GoalsPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/login/otp" element={<OtpVerifyPage />} />
      <Route path="/start" element={<StartPage />} />

      {/* Public, without login: the links for Google Play */}
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/delete-account" element={<DeleteAccountPage />} />

      {/* About You flow — no bottom tab bar */}
      <Route path="/about-you" element={<AboutYouFlow />} />
      <Route path="/about-you/doctor" element={<DoctorScreen />} />
      <Route path="/about-you/targets" element={<TargetsScreen />} />

      <Route
        path="*"
        element={
          <PhoneShell className="pb-24">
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
          </PhoneShell>
        }
      />
    </Routes>
  );
}
