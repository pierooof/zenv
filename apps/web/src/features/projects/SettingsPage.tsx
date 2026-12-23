import type { Member } from '@zenv/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ConfirmButton } from '../../components/confirm.tsx';
import { Button, ErrorMessage, Field, inputClass, PageTitle, Section } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { queryClient } from '../../lib/session.ts';
import { Environments } from './Environments.tsx';
import { useProject } from './useProject.ts';

const refreshAll = () =>
  Promise.all([queryClient.invalidateQueries({ queryKey: ['projects'] }), queryClient.invalidateQueries({ queryKey: ['project'] })]);

export function SettingsPage() {
  const { project, path, can } = useProject();
  const navigate = useNavigate();
  const save = useMutation({ mutationFn: (body: object) => api('PATCH', path, body), onSuccess: refreshAll });
  if (!project) return null;
  return (
    <>
      <PageTitle>Ajustes</PageTitle>
      <Section title="Proyecto">
        <form
          className="grid max-w-md gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate(Object.fromEntries(new FormData(event.currentTarget)));
          }}
        >
          <Field label="Nombre" name="name" defaultValue={project.name} required maxLength={100} disabled={!can('project.update')} autoComplete="off" />
          <Field label="Descripción" name="description" defaultValue={project.description} maxLength={500} disabled={!can('project.update')} autoComplete="off" />
          <ErrorMessage error={save.error} />
          {can('project.update') && (
            <div className="flex items-center gap-3">
              <Button type="submit" busy={save.isPending}>Guardar</Button>
              {save.isSuccess && <output className="text-muted">Guardado</output>}
            </div>
          )}
        </form>
      </Section>
      <Environments />
      {can('project.transfer') && <Transfer />}
      {can('project.delete') && (
        <Section title="Eliminar proyecto">
          <p className="max-w-prose text-muted">Borra sus entornos, variables, historial y claves. No se puede deshacer.</p>
          <div>
            <ConfirmButton
              label="Eliminar proyecto" title="¿Eliminar el proyecto?" typeToConfirm={project.name}
              action={() => api('DELETE', path)}
              onDone={async () => {
                await navigate('/');
                await queryClient.invalidateQueries({ queryKey: ['projects'] });
              }}
            >
              Se borrarán todos los entornos y sus variables, incluido el historial.
            </ConfirmButton>
          </div>
        </Section>
      )}
    </>
  );
}

function Transfer() {
  const { projectId, path } = useProject();
  const [userId, setUserId] = useState('');
  const members = useQuery({ queryKey: ['project', projectId, 'members'], queryFn: () => api<Member[]>('GET', `${path}/members`) });
  const candidates = members.data?.filter((m) => m.role !== 'OWNER') ?? [];
  return (
    <Section title="Transferir proyecto">
      <p className="max-w-prose text-muted">
        {candidates.length ? 'La otra persona pasa a ser Owner y tú quedas como Admin.' : 'Invita antes a la persona que será el nuevo Owner.'}
      </p>
      {!!candidates.length && (
        <div className="flex flex-wrap gap-3">
          <select aria-label="Nuevo Owner" className={`${inputClass} w-auto`} value={userId} onChange={(event) => setUserId(event.target.value)}>
            <option value="">Elige a un miembro</option>
            {candidates.map((m) => <option key={m.userId} value={m.userId}>{m.name} ({m.email})</option>)}
          </select>
          {userId && (
            <ConfirmButton label="Transferir" title="¿Transferir el proyecto?" action={() => api('POST', `${path}/transfer`, { userId })} onDone={refreshAll}>
              Solo el nuevo Owner podrá devolvértelo.
            </ConfirmButton>
          )}
        </div>
      )}
    </Section>
  );
}
