import { useMutation } from '@tanstack/react-query';
import { isDemo } from '@zenv/shared';
import { Link, Navigate, Outlet, Route, Routes } from 'react-router';
import { Sign } from './components/Sign.tsx';
import { ThemeToggle } from './components/ThemeToggle.tsx';
import { Button, ErrorMessage, linkClass, Loading, PageTitle, SignUpLink } from './components/ui.tsx';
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

const NotFound = () => (
  <div className="mx-auto max-w-7xl pt-8">
    <Sign kind="different" className="mb-8 size-40 sm:size-64" />
    <PageTitle>Esta página no existe</PageTitle>
    <Link to="/" className={linkClass}>Volver a tus proyectos</Link>
  </div>
);

function SignedOutOnly() {
  const { data: me, isPending } = useMe();
  if (isPending) return <Loading />;
  // Desde la demo se puede crear una cuenta o entrar en la propia.
  return me && !isDemo(me.id) ? <Navigate to="/" replace /> : <Outlet />;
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
      {isDemo(me.id) ? (
        <p className="border-b border-line px-4 py-1.5 text-center">Estás en la demo: datos inventados, solo lectura. <SignUpLink /></p>
      ) : config?.demoMode && (
        <p className="border-b border-line px-4 py-1.5 text-center text-warn">Demostración pública: no guardes secretos reales.</p>
      )}
      <a href="#contenido" className="sr-only z-10 bg-open p-3 font-semibold text-open-ink focus:not-sr-only focus:absolute">Saltar al contenido</a>
      <header className="px-4 sm:px-8">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-3">
        <Link to="/" className="display flex items-center gap-2.5 text-xl"><Sign kind="zenv" className="size-6" />Zenv</Link>
        <nav aria-label="Cuenta" className="ml-auto flex items-center gap-5">
          <ThemeToggle />
          <Link to="/cuenta" className="equals-under pt-1 font-semibold">{me.name}</Link>
          <Button variant="ghost" busy={logout.isPending} onClick={() => logout.mutate()}>Salir</Button>
        </nav>
        </div>
      </header>
      <main id="contenido" tabIndex={-1} className="px-4 pt-4 pb-20 outline-none sm:px-8"><Outlet /></main>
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
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
