import { PASSWORD_MIN } from '@zenv/shared';
import { useMutation } from '@tanstack/react-query';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Sign } from '../../components/Sign.tsx';
import { ThemeToggle } from '../../components/ThemeToggle.tsx';
import { Button, ErrorMessage, Field, linkClass } from '../../components/ui.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { refreshSession, useConfig } from '../../lib/session.ts';

const passwordHint = `Mínimo ${PASSWORD_MIN} caracteres. Una frase larga funciona bien.`;

const fields = (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  return Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
};

export function AuthLayout({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  const { data: config } = useConfig();
  return (
    <div className="grid min-h-dvh grid-rows-[auto_1fr] lg:grid-cols-[1.15fr_1fr] lg:grid-rows-1">
      <title>{`${title} · Zenv`}</title>
      <header className="flex items-center gap-4 overflow-hidden bg-open p-5 text-open-ink lg:flex-col lg:items-start lg:justify-between lg:gap-8 lg:p-10">
        <Sign kind="zenv" className="size-28 shrink-0 lg:-ml-[4%] lg:h-auto lg:w-[min(100%,62dvh)]" />
        <p className="lg:max-w-md lg:text-xl">
          <strong className="display block text-3xl lg:mb-2 lg:text-6xl">Zenv</strong>
          Variables de entorno cifradas. Cada lectura queda registrada.
        </p>
      </header>
      <main className="mx-auto w-full max-w-md px-5 py-10 sm:py-16 lg:self-center">
      <div className="mb-8 flex items-start justify-between gap-4">
        <h1 className="display text-[clamp(2rem,1.6rem+1.6vw,3rem)]">{title}</h1>
        <ThemeToggle />
      </div>
      {config?.demoMode && (
        <p className="mb-5 border-l-8 border-warn pl-3 text-warn">
          Esto es una demostración pública. No guardes secretos reales.
        </p>
      )}
      {children}
      {footer && <div className="mt-8 grid justify-items-start gap-3">{footer}</div>}
      </main>
    </div>
  );
}

const Sent = ({ children }: { children: ReactNode }) => <output className="block border-l-8 border-ink py-1 pl-4 text-lg">{children}</output>;

/** Lee el token del enlace del correo y lo quita de la barra de direcciones y del historial. */
export function useLinkToken() {
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '');
  useEffect(() => window.history.replaceState(window.history.state, '', window.location.pathname), []);
  return token;
}

export function LoginPage() {
  const { data: config } = useConfig();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const demo = useMutation({
    mutationFn: () => api('POST', '/auth/demo'),
    onSuccess: async () => {
      await refreshSession();
      await navigate('/');
    },
  });
  const login = useMutation({
    mutationFn: (body: Record<string, string>) => api('POST', '/auth/login', body),
    onSuccess: refreshSession,
  });
  const resend = useMutation({ mutationFn: () => api('POST', '/auth/resend-verification', { email }) });
  const unverified = login.error instanceof ApiError && login.error.code === 'EMAIL_NOT_VERIFIED';
  return (
    <AuthLayout
      title="Entrar"
      footer={
        <>
          <Link to="/recuperar" className={linkClass}>He olvidado mi contraseña</Link>
          {config?.registrationEnabled && <Link to="/registro" className={linkClass}>Crear una cuenta</Link>}
        </>
      }
    >
      {config?.demoLoginEnabled && (
        <div className="mb-8 grid gap-2 border-b border-line pb-8">
          <Button variant="primary" className="h-11 text-lg" busy={demo.isPending} onClick={() => demo.mutate()}>Ver demo</Button>
          <p className="text-muted">Sin cuenta ni contraseña. Datos inventados, solo para mirar.</p>
          <ErrorMessage error={demo.error} />
        </div>
      )}
      <form className="grid gap-4" onSubmit={(event) => login.mutate(fields(event))}>
        <Field label="Correo" name="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field label="Contraseña" name="password" type="password" autoComplete="current-password" required />
        <ErrorMessage error={login.error} />
        <Button type="submit" variant="primary" busy={login.isPending}>Entrar</Button>
        {unverified && !resend.isSuccess && (
          <Button busy={resend.isPending} onClick={() => resend.mutate()}>Reenviar el correo de confirmación</Button>
        )}
        {resend.isSuccess && <Sent>Te hemos enviado otro correo de confirmación.</Sent>}
        <ErrorMessage error={resend.error} />
      </form>
    </AuthLayout>
  );
}

export function RegisterPage() {
  const register = useMutation({ mutationFn: (body: Record<string, string>) => api('POST', '/auth/register', body) });
  return (
    <AuthLayout title="Crear una cuenta" footer={<Link to="/entrar" className={linkClass}>Ya tengo una cuenta</Link>}>
      {register.isSuccess ? (
        <Sent>Revisa tu correo: te hemos enviado un enlace para activar la cuenta.</Sent>
      ) : (
        <form className="grid gap-4" onSubmit={(event) => register.mutate(fields(event))}>
          <Field label="Nombre" name="name" autoComplete="name" required maxLength={100} />
          <Field label="Correo" name="email" type="email" autoComplete="username" required />
          <Field label="Contraseña" name="password" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} maxLength={128} hint={passwordHint} />
          <ErrorMessage error={register.error} />
          <Button type="submit" variant="primary" busy={register.isPending}>Crear cuenta</Button>
        </form>
      )}
    </AuthLayout>
  );
}

export function VerifyEmailPage() {
  const token = useLinkToken();
  const navigate = useNavigate();
  const verify = useMutation({
    mutationFn: (body: Record<string, string>) => api('POST', '/auth/verify-email', { ...body, token }),
    onSuccess: async () => {
      await refreshSession();
      await navigate('/', { replace: true });
    },
  });
  return (
    <AuthLayout title="Confirma tu correo" footer={<Link to="/entrar" className={linkClass}>Volver a la entrada</Link>}>
      <form className="grid gap-4" onSubmit={(event) => verify.mutate(fields(event))}>
        <Field
          label="Contraseña" name="password" type="password" autoComplete="current-password" required
          hint="La que elegiste al registrarte. Si no fuiste tú, recupera la contraseña para quedarte con la cuenta."
        />
        <ErrorMessage error={verify.error} />
        <Button type="submit" variant="primary" busy={verify.isPending}>Activar la cuenta</Button>
      </form>
    </AuthLayout>
  );
}

export function ForgotPasswordPage() {
  const forgot = useMutation({ mutationFn: (body: Record<string, string>) => api('POST', '/auth/forgot-password', body) });
  return (
    <AuthLayout title="Recuperar la contraseña" footer={<Link to="/entrar" className={linkClass}>Volver a la entrada</Link>}>
      {forgot.isSuccess ? (
        <Sent>Si hay una cuenta con ese correo, recibirás un enlace válido durante 30 minutos.</Sent>
      ) : (
        <form className="grid gap-4" onSubmit={(event) => forgot.mutate(fields(event))}>
          <Field label="Correo" name="email" type="email" autoComplete="username" required />
          <ErrorMessage error={forgot.error} />
          <Button type="submit" variant="primary" busy={forgot.isPending}>Enviar enlace</Button>
        </form>
      )}
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const token = useLinkToken();
  const reset = useMutation({ mutationFn: (body: Record<string, string>) => api('POST', '/auth/reset-password', { ...body, token }) });
  return (
    <AuthLayout title="Elige una contraseña nueva" footer={<Link to="/entrar" className={linkClass}>Ir a la entrada</Link>}>
      {reset.isSuccess ? (
        <Sent>Contraseña cambiada. Hemos cerrado todas tus sesiones.</Sent>
      ) : (
        <form className="grid gap-4" onSubmit={(event) => reset.mutate(fields(event))}>
          <Field label="Contraseña nueva" name="password" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} maxLength={128} hint={passwordHint} />
          <ErrorMessage error={reset.error} />
          <Button type="submit" variant="primary" busy={reset.isPending}>Guardar contraseña</Button>
        </form>
      )}
    </AuthLayout>
  );
}
