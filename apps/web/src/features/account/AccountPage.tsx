import { type Me, PASSWORD_MIN, type SessionInfo } from '@zenv/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type ReactNode, useRef, useState } from 'react';
import { Button, Dialog, ErrorMessage, Field, Loading, PageTitle } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { formatAgo } from '../../lib/format.ts';
import { forgetSession, queryClient, useMe } from '../../lib/session.ts';
import { useReauth } from '../auth/reauth.tsx';

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="grid gap-4 border-t border-line py-6">
    <h2 className="text-base font-semibold">{title}</h2>
    {children}
  </section>
);

function Profile({ me }: { me: Me }) {
  const save = useMutation({
    mutationFn: (name: string) => api<Me>('PATCH', '/me', { name }),
    onSuccess: (data) => queryClient.setQueryData(['me'], data),
  });
  return (
    <form
      className="grid max-w-sm gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(String(new FormData(event.currentTarget).get('name')));
      }}
    >
      <Field label="Correo" value={me.email} disabled />
      <Field label="Nombre" name="name" defaultValue={me.name} required maxLength={100} autoComplete="name" />
      <ErrorMessage error={save.error} />
      <div className="flex items-center gap-3">
        <Button type="submit" busy={save.isPending}>Guardar nombre</Button>
        {save.isSuccess && <output className="text-muted">Guardado</output>}
      </div>
    </form>
  );
}

function PasswordForm() {
  const form = useRef<HTMLFormElement>(null);
  const change = useMutation({
    mutationFn: (body: object) => api('POST', '/me/password', body),
    onSuccess: async () => {
      form.current?.reset();
      await queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
  });
  return (
    <form
      ref={form}
      className="grid max-w-sm gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        change.mutate(Object.fromEntries(new FormData(event.currentTarget)));
      }}
    >
      <Field label="Contraseña actual" name="currentPassword" type="password" autoComplete="current-password" required />
      <Field label="Contraseña nueva" name="newPassword" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} maxLength={128} hint={`Mínimo ${PASSWORD_MIN} caracteres. Se cerrarán tus demás sesiones.`} />
      <ErrorMessage error={change.error} />
      <div className="flex items-center gap-3">
        <Button type="submit" busy={change.isPending}>Cambiar contraseña</Button>
        {change.isSuccess && <output className="text-muted">Contraseña cambiada</output>}
      </div>
    </form>
  );
}

function Sessions() {
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api<SessionInfo[]>('GET', '/me/sessions') });
  const revoke = useMutation({
    mutationFn: (id: string) => api('DELETE', `/me/sessions/${id}`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['sessions'] }),
  });
  if (sessions.isPending) return <Loading />;
  return (
    <>
      <ErrorMessage error={sessions.error ?? revoke.error} />
      <ul className="divide-y divide-line rounded-md border border-line bg-surface">
        {sessions.data?.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-4 px-3 py-2">
            <div className="min-w-0">
              <p className="truncate" title={s.userAgent ?? ''}>{s.userAgent ?? 'Navegador desconocido'}</p>
              <p className="text-muted">{s.ip} · {formatAgo(s.lastSeenAt)}</p>
            </div>
            {s.isCurrent ? <span className="text-muted">Esta sesión</span> : <Button onClick={() => revoke.mutate(s.id)}>Cerrar</Button>}
          </li>
        ))}
      </ul>
    </>
  );
}

function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const withReauth = useReauth();
  const remove = useMutation({ mutationFn: () => withReauth(() => api('DELETE', '/me')), onSuccess: forgetSession });
  const close = () => {
    setOpen(false);
    remove.reset();
  };
  return (
    <>
      <p className="max-w-prose text-muted">Borra tu nombre y tu correo y te saca de todos los proyectos. No se puede deshacer.</p>
      <div><Button variant="danger" onClick={() => setOpen(true)}>Eliminar mi cuenta</Button></div>
      {open && (
        <Dialog title="¿Eliminar tu cuenta?" onClose={close}>
          <p className="mb-4">Perderás el acceso de inmediato y no podrás recuperarla.</p>
          <ErrorMessage error={remove.error} />
          <div className="mt-4 flex justify-end gap-2">
            <Button onClick={close}>Cancelar</Button>
            <Button variant="danger" busy={remove.isPending} onClick={() => remove.mutate()}>Eliminar cuenta</Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

export function AccountPage() {
  const { data: me } = useMe();
  if (!me) return null;
  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle>Tu cuenta</PageTitle>
      <Section title="Perfil"><Profile me={me} /></Section>
      <Section title="Contraseña"><PasswordForm /></Section>
      <Section title="Sesiones abiertas"><Sessions /></Section>
      <Section title="Eliminar cuenta"><DeleteAccount /></Section>
    </div>
  );
}
