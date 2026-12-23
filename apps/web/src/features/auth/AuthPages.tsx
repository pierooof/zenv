import { PASSWORD_MIN } from '@zenv/shared';
import { useMutation } from '@tanstack/react-query';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button, ErrorMessage, Field } from '../../components/ui.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { refreshSession, useConfig } from '../../lib/session.ts';

export const linkClass = 'text-accent underline underline-offset-2';
const passwordHint = `Mínimo ${PASSWORD_MIN} caracteres. Una frase larga funciona bien.`;

const fields = (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  return Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
};

export function AuthLayout({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  const { data: config } = useConfig();
  return (
    <main className="mx-auto w-full max-w-sm px-5 py-16">
      <p className="mb-8 font-semibold">Zenv</p>
      <h1 className="mb-5 text-xl font-semibold">{title}</h1>
      {config?.demoMode && (
        <p className="mb-5 rounded-md border border-warn p-3 text-warn">
          Esto es una demostración pública. No guardes secretos reales.
        </p>
      )}
      {children}
      {footer && <div className="mt-6 grid gap-2 text-muted">{footer}</div>}
    </main>
  );
}

const Sent = ({ children }: { children: ReactNode }) => <output className="block rounded-md border border-line bg-surface p-3">{children}</output>;

/** Lee el token del enlace del correo y lo quita de la barra de direcciones y del historial. */
export function useLinkToken() {
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '');
  useEffect(() => window.history.replaceState(window.history.state, '', window.location.pathname), []);
  return token;
}

export function LoginPage() {
  const { data: config } = useConfig();
  const [email, setEmail] = useState('');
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
