import { StrictMode, type ReactNode } from "react";
import { stackTables } from "./stackTables";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Layout } from "./components/Layout";
import { AccountPage } from "./pages/Account";
import { CardPage } from "./pages/Card";
import { EscrowDetailPage, EscrowPage } from "./pages/Escrow";
import { CryptoPage, WalletDetailPage } from "./pages/Wallets";
import { AdminPage } from "./pages/Admin";
import { AdminUserPage } from "./pages/AdminUser";
import { StatementPage } from "./pages/Statement";
import { TradingRecordsPage } from "./pages/TradingRecords";
import { ProPage } from "./pages/Pro";
import { AdminLedgerPage } from "./pages/AdminLedger";
import { AIHubPage } from "./pages/AIHub";
import { BotsPage } from "./pages/Bots";
import { ConnectionsPage, ConnectSandboxPage } from "./pages/Connections";
import { ForgotPasswordPage, LoginPage, RegisterPage, ResetPasswordPage } from "./pages/Auth";
import { VerifyPersonPage } from "./pages/VerifyPerson";
import { DashboardPage } from "./pages/Dashboard";
import { PayPage } from "./pages/Pay";
import { PaymentsPage } from "./pages/Payments";
import { SettingsPage } from "./pages/Settings";
import { TradingPage } from "./pages/Trading";
import { WalletPage } from "./pages/Wallet";
import { AboutPage } from "./site/About";
import { DemoPage } from "./site/Demo";
import { FeaturesPage } from "./site/Features";
import { HomePage } from "./site/Home";
import { PricingPage } from "./site/Pricing";
import { SecurityPage } from "./site/Security";
import { FeesPage, LegalPage } from "./site/Legal";
import { SiteLayout } from "./site/SiteLayout";
import { setupPwa } from "./pwa";
import { initNative, isNative } from "./native";
import { AppLock } from "./components/AppLock";
import { applyTheme, AuthProvider, ToastProvider, useAuth } from "./state";
import { ReauthProvider } from "./components/reauth";
import { LearnPage } from "./pages/Learn";
import { HelpPage } from "./pages/Help";
import { AdminSupportPage } from "./pages/AdminSupport";
import { UpgradePage } from "./pages/Upgrade";
import "./styles.css";

try {
  const saved = localStorage.getItem("aurex-theme");
  applyTheme(saved === "dark" ? "dark" : "light");
} catch {
  /* storage unavailable */
}

setupPwa();
stackTables(document.getElementById("root")!);

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="auth-wrap"><span className="spinner" aria-label="Loading" /></div>;
  if (!user && !navigator.onLine) {
    // Offline we can't confirm the session, so don't bounce the user to the login page.
    return (
      <div className="auth-wrap">
        <div className="card auth-card" style={{ textAlign: "center" }}>
          <h1 style={{ fontSize: 22 }}>You're offline</h1>
          <p className="muted small" style={{ margin: "8px 0 16px" }}>Aurex needs a connection to show your balances and keep your money safe.</p>
          <button className="btn block" onClick={() => window.location.reload()}>Try again</button>
        </div>
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  // Use the router's location, not window.location: right after sign-in the address bar may already
  // show the destination while this component renders one last time.
  const location = useLocation();
  if (loading) return <div className="auth-wrap"><span className="spinner" aria-label="Loading" /></div>;
  if (user) {
    const next = new URLSearchParams(location.search).get("next");
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={next && next.startsWith("/") && !next.startsWith("//") ? next : (from ?? "/app")} replace />;
  }
  return <>{children}</>;
}

// The apps restore their saved session before anything renders.
void initNative().finally(() => createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppLock>
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <ReauthProvider>
          <Routes>
            <Route element={<SiteLayout />}>
              {/* The apps open on the app itself, not the website's home page. */}
              <Route path="/" element={isNative ? <Navigate to="/app" replace /> : <HomePage />} />
              <Route path="/features" element={<FeaturesPage />} />
              <Route path="/pricing" element={<PricingPage />} />
              <Route path="/security" element={<SecurityPage />} />
              <Route path="/terms" element={<LegalPage doc="terms" />} />
              <Route path="/privacy" element={<LegalPage doc="privacy" />} />
              <Route path="/complaints" element={<LegalPage doc="complaints" />} />
              <Route path="/risk" element={<LegalPage doc="risk" />} />
              <Route path="/fees" element={<FeesPage />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/demo" element={<DemoPage />} />
            </Route>
            <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
            <Route path="/register" element={<PublicOnly><RegisterPage /></PublicOnly>} />
            <Route path="/forgot-password" element={<PublicOnly><ForgotPasswordPage /></PublicOnly>} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/verify-person/:token?" element={<VerifyPersonPage />} />
            <Route path="/pay/:handle" element={<PayPage />} />
            <Route path="/connect/sandbox" element={<RequireAuth><ConnectSandboxPage /></RequireAuth>} />
            <Route path="/app" element={<RequireAuth><Layout /></RequireAuth>}>
              <Route index element={<DashboardPage />} />
              <Route path="wallet" element={<WalletPage />} />
              <Route path="wallet/crypto" element={<CryptoPage />} />
              <Route path="wallet/:id" element={<WalletDetailPage />} />
              <Route path="connections" element={<ConnectionsPage />} />
              <Route path="payments" element={<PaymentsPage />} />
              <Route path="ai" element={<AIHubPage />} />
              <Route path="trading" element={<TradingPage />} />
              <Route path="learn" element={<LearnPage />} />
              <Route path="bots" element={<BotsPage />} />
              <Route path="upgrade" element={<UpgradePage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="admin" element={<AdminPage />} />
              <Route path="admin/users/:id" element={<AdminUserPage />} />
              <Route path="account" element={<AccountPage />} />
              <Route path="card" element={<CardPage />} />
              <Route path="escrow" element={<EscrowPage />} />
              <Route path="escrow/:id" element={<EscrowDetailPage />} />
              <Route path="statement" element={<StatementPage />} />
              <Route path="trading/records" element={<TradingRecordsPage />} />
              <Route path="pro" element={<ProPage />} />
              <Route path="admin/ledger" element={<AdminLedgerPage />} />
              <Route path="admin/support" element={<AdminSupportPage />} />
              <Route path="help" element={<HelpPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </ReauthProvider>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
    </AppLock>
  </StrictMode>,
));
