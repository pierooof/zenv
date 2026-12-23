import { canManageRole, type Invitation, invitableRoles, type Member, type Role } from '@zenv/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef } from 'react';
import { ConfirmButton } from '../../components/confirm.tsx';
import { Button, ErrorMessage, Field, inputClass, Loading, PageTitle, Section } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { formatDate } from '../../lib/format.ts';
import { roleHints, roleLabels } from '../../lib/labels.ts';
import { queryClient, useMe } from '../../lib/session.ts';
import { useNavigate } from 'react-router';
import { useProject } from './useProject.ts';

const cell = 'px-3 py-2 text-left';

export function MembersPage() {
  const { project, projectId, path, can } = useProject();
  const { data: me } = useMe();
  const navigate = useNavigate();
  const members = useQuery({ queryKey: ['project', projectId, 'members'], queryFn: () => api<Member[]>('GET', `${path}/members`) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['project', projectId] });
  const changeRole = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: string }) => api('PATCH', `${path}/members/${userId}`, { role }),
    onSettled: refresh,
  });
  if (!project || !me || members.isPending) return <Loading />;
  const manageable = invitableRoles.filter((role) => canManageRole(project.role, role));

  return (
    <>
      <PageTitle>Miembros</PageTitle>
      <ErrorMessage error={members.error ?? changeRole.error} />
      <div className="mb-6 overflow-x-auto rounded-md border border-line bg-surface">
        <table className="w-full">
          <thead className="border-b border-line text-muted">
            <tr><th className={cell}>Nombre</th><th className={cell}>Correo</th><th className={cell}>Rol</th><th className={cell}><span className="sr-only">Acciones</span></th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {members.data?.map((m) => {
              const manages = canManageRole(project.role, m.role);
              const isMe = m.userId === me.id;
              return (
                <tr key={m.userId}>
                  <td className={cell}>{m.name}{isMe && <span className="text-muted"> (tú)</span>}</td>
                  <td className={cell}>{m.email}</td>
                  <td className={cell}>
                    {manages ? (
                      <RoleSelect label={`Rol de ${m.name}`} options={manageable} value={m.role} disabled={changeRole.isPending} onChange={(role) => changeRole.mutate({ userId: m.userId, role })} />
                    ) : (
                      roleLabels[m.role]
                    )}
                  </td>
                  <td className={`${cell} text-right`}>
                    {(manages || (isMe && m.role !== 'OWNER')) && (
                      <ConfirmButton
                        label={isMe ? 'Salir del proyecto' : 'Expulsar'}
                        title={isMe ? '¿Salir del proyecto?' : `¿Expulsar a ${m.name}?`}
                        action={() => api('DELETE', `${path}/members/${m.userId}`)}
                        onDone={async () => {
                          if (isMe) await navigate('/');
                          await queryClient.invalidateQueries({ queryKey: isMe ? ['projects'] : ['project', projectId] });
                        }}
                      >
                        {isMe
                          ? 'Perderás el acceso de inmediato.'
                          : 'Perderá el acceso de inmediato. Si ha leído secretos, cámbialos también en el servicio de origen: pudo copiarlos.'}
                      </ConfirmButton>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {can('member.manage') && <Invitations path={path} projectId={projectId} roles={manageable} />}
    </>
  );
}

type RoleSelectProps = { label: string; options: readonly Role[]; value?: Role; name?: string; disabled?: boolean; onChange?: (role: string) => void };

function RoleSelect({ label, options, onChange, ...props }: RoleSelectProps) {
  return (
    <select aria-label={label} className={`${inputClass} w-auto`} {...props} onChange={(event) => onChange?.(event.target.value)}>
      {options.map((role) => <option key={role} value={role}>{roleLabels[role]}</option>)}
    </select>
  );
}

function Invitations({ path, projectId, roles }: { path: string; projectId: string; roles: readonly Role[] }) {
  const form = useRef<HTMLFormElement>(null);
  const queryKey = ['project', projectId, 'invitations'];
  const pending = useQuery({ queryKey, queryFn: () => api<Invitation[]>('GET', `${path}/invitations`) });
  const refresh = () => queryClient.invalidateQueries({ queryKey });
  const invite = useMutation({
    mutationFn: (body: object) => api('POST', `${path}/invitations`, body),
    onSuccess: async () => {
      form.current?.reset();
      await refresh();
    },
  });
  const revoke = useMutation({ mutationFn: (id: string) => api('DELETE', `${path}/invitations/${id}`), onSettled: refresh });
  return (
    <Section title="Invitar">
      <form
        ref={form}
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          invite.mutate(Object.fromEntries(new FormData(event.currentTarget)));
        }}
      >
        <div className="w-72"><Field label="Correo de la persona" name="email" type="email" required autoComplete="off" /></div>
        <RoleSelect label="Rol de la invitación" name="role" options={roles} />
        <Button type="submit" variant="primary" busy={invite.isPending}>Enviar invitación</Button>
      </form>
      <ErrorMessage error={invite.error ?? revoke.error ?? pending.error} />
      <dl className="grid gap-1 text-muted">
        {roles.map((role) => <div key={role}><dt className="inline font-medium">{roleLabels[role]}: </dt><dd className="inline">{roleHints[role]}</dd></div>)}
      </dl>
      {!!pending.data?.length && (
        <ul aria-label="Invitaciones pendientes" className="divide-y divide-line rounded-md border border-line bg-surface">
          {pending.data.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-4 px-3 py-2">
              <span>{i.email} <span className="text-muted">· {roleLabels[i.role]} · caduca el {formatDate(i.expiresAt)}</span></span>
              {roles.includes(i.role) && <Button busy={revoke.isPending} onClick={() => revoke.mutate(i.id)}>Revocar</Button>}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
