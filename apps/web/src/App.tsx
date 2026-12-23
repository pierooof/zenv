import { useMutation } from '@tanstack/react-query';
import { Link, Navigate, Outlet, Route, Routes } from 'react-router';
import { Button, ErrorMessage, Loading } from './components/ui.tsx';
import { AccountPage } from './features/account/AccountPage.tsx';
import { ForgotPasswordPage, LoginPage, RegisterPage, ResetPasswordPage, VerifyEmailPage } from './features/auth/AuthPages.tsx';
import { ReauthProvider } from './features/auth/reauth.tsx';
import { AuditPage, HistoryPage } from './features/history/HistoryPage.tsx';
import { DashboardPage } from './features/projects/DashboardPage.tsx';
import { InvitationPage } from './features/projects/InvitationPage.tsx';
import { MembersPage } from './features/projects/MembersPage.tsx';
import { ProjectLayout } from './features/projects/ProjectLayout.tsx';
import { SettingsPage } from './features/projects/SettingsPage.tsx';
import { ComparePage } from './features/variables/ComparePage.tsx';
import { EnvironmentPage, FirstEnvironment } from './features/variables/EnvironmentPage.tsx';
import { api } from './lib/api.ts';
import { forgetSession, useConfig, useMe } from './lib/session.ts';

function SignedOutOnly() {
  const { data: me, isPending } = useMe();
  if (isPending) return <Loading />;
  return me ? <Navigate to="/" replace /> : <Outlet />;
}

function Shell() {
  const { data: me, isPending, error } = useMe();
  const { data: config } = useConfig();
  const logout = useMutation({ mutationFn: () => api('POST', '/auth/logout'), onSuccess: forgetSession });
  if (isPending) return <Loading />;
  if (error) return <main className="p-6"><ErrorMessage error={error} /></main>;
  if (!me) return <Navigate to="/entrar" replace />;
  return (
    <ReauthProvider>
      {config?.demoMode && (
        <p className="border-b border-line px-4 py-1.5 text-center text-warn">Demostración pública: no guardes secretos reales.</p>
      )}
      <header className="flex h-12 items-center gap-3 border-b border-line bg-surface px-4">
        <Link to="/" className="font-semibold">Zenv</Link>
        <nav aria-label="Cuenta" className="ml-auto flex items-center gap-1">
          <Link to="/cuenta" className="rounded-md px-2 py-1 text-muted hover:bg-hover hover:text-ink">{me.name}</Link>
          <Button variant="ghost" busy={logout.isPending} onClick={() => logout.mutate()}>Salir</Button>
        </nav>
      </header>
      <main className="px-4 py-6 sm:px-6"><Outlet /></main>
    </ReauthProvider>
  );
}

export function App() {
  return (
    <Routes>
      <Route element={<SignedOutOnly />}>
        <Route path="/entrar" element={<LoginPage />} />
        <Route path="/registro" element={<RegisterPage />} />
        <Route path="/recuperar" element={<ForgotPasswordPage />} />
      </Route>
      <Route path="/verificar" element={<VerifyEmailPage />} />
      <Route path="/invitacion" element={<InvitationPage />} />
      <Route path="/restablecer" element={<ResetPasswordPage />} />
      <Route element={<Shell />}>
        <Route index element={<DashboardPage />} />
        <Route path="/proyectos/:projectId" element={<ProjectLayout />}>
          <Route index element={<FirstEnvironment />} />
          <Route path="entornos" element={<FirstEnvironment />} />
          <Route path="entornos/:environmentId" element={<EnvironmentPage />} />
          <Route path="comparar" element={<ComparePage />} />
          <Route path="historial" element={<HistoryPage />} />
          <Route path="auditoria" element={<AuditPage />} />
          <Route path="miembros" element={<MembersPage />} />
          <Route path="ajustes" element={<SettingsPage />} />
        </Route>
        <Route path="/cuenta" element={<AccountPage />} />
        <Route path="*" element={<h1 className="text-lg font-semibold">Esta página no existe</h1>} />
      </Route>
    </Routes>
  );
}
