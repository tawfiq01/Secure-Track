import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/AuthContext";
import { BrandingProvider } from "./lib/BrandingContext";
import { ThemeProvider } from "./lib/ThemeContext";
import { Login } from "./pages/Login";
import { AccountPage } from "./pages/AccountPage";
import { Layout } from "./pages/Layout";
import { Dashboard } from "./pages/Dashboard";
import { ProductsPage } from "./pages/ProductsPage";
import { ProductDetailPage } from "./pages/ProductDetailPage";
import { ClientsPage } from "./pages/ClientsPage";
import { ClientDetailPage } from "./pages/ClientDetailPage";
import { VulnerabilitiesPage } from "./pages/VulnerabilitiesPage";
import { VulnerabilityDetailPage } from "./pages/VulnerabilityDetailPage";
import { ManagementBoardPage } from "./pages/ManagementBoardPage";
import { RemindersPage } from "./pages/RemindersPage";
import { SecurityTestingPage } from "./pages/SecurityTestingPage";
import { SecurityTestDetailPage } from "./pages/SecurityTestDetailPage";
import { ClientFindingsPage } from "./pages/ClientFindingsPage";
import { IntegrationsPage } from "./pages/IntegrationsPage";
import { DatabasePermissionsPage } from "./pages/DatabasePermissionsPage";
import { DatabaseAccountDetailPage } from "./pages/DatabaseAccountDetailPage";
import { ActionsPage } from "./pages/ActionsPage";
import { NotificationsPage } from "./pages/NotificationsPage";
import { EmployeesPage } from "./pages/EmployeesPage";
import { MigrationPage } from "./pages/MigrationPage";
import {
  ConfigBrandingPage,
  ConfigCategoriesPage,
  ConfigDatabaseTypesPage,
  ConfigDependenciesPage,
  ConfigRolesPage,
  ConfigTechnologiesPage,
  ConfigVulnerabilityCategoriesPage,
} from "./pages/ConfigurationPage";

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="app-loading">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

function Routed() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route path="/" element={<Dashboard />} />
        <Route path="/products" element={<ProductsPage />} />
        <Route path="/products/:id" element={<ProductDetailPage />} />
        <Route path="/clients" element={<ClientsPage />} />
        <Route path="/clients/:id" element={<ClientDetailPage />} />
        <Route path="/vulnerabilities" element={<VulnerabilitiesPage />} />
        <Route path="/vulnerabilities/:id" element={<VulnerabilityDetailPage />} />
        <Route path="/security-tests" element={<SecurityTestingPage />} />
        <Route path="/security-tests/:id" element={<SecurityTestDetailPage />} />
        <Route path="/client-findings" element={<ClientFindingsPage />} />
        <Route path="/management-board" element={<ManagementBoardPage />} />
        <Route path="/reminders" element={<RemindersPage />} />
        <Route path="/integrations" element={<IntegrationsPage />} />
        <Route path="/database-permissions" element={<DatabasePermissionsPage />} />
        <Route path="/database-accounts/:id" element={<DatabaseAccountDetailPage />} />
        <Route path="/actions" element={<ActionsPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/employees" element={<EmployeesPage />} />
        <Route path="/migration" element={<MigrationPage />} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="/configuration" element={<Navigate to="/configuration/categories" replace />} />
        <Route path="/configuration/categories" element={<ConfigCategoriesPage />} />
        <Route path="/configuration/technologies" element={<ConfigTechnologiesPage />} />
        <Route path="/configuration/dependencies" element={<ConfigDependenciesPage />} />
        <Route path="/configuration/database-types" element={<ConfigDatabaseTypesPage />} />
        <Route path="/configuration/vulnerability-categories" element={<ConfigVulnerabilityCategoriesPage />} />
        <Route path="/configuration/roles" element={<ConfigRolesPage />} />
        <Route path="/configuration/branding" element={<ConfigBrandingPage />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <BrandingProvider>
        <AuthProvider>
          <Routed />
        </AuthProvider>
      </BrandingProvider>
    </ThemeProvider>
  );
}
