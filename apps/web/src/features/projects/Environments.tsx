import type { Environment } from '@zenv/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { ConfirmButton } from '../../components/confirm.tsx';
import { ProtectedBadge } from '../../components/ProtectedBadge.tsx';
import { Button, Dialog, ErrorMessage, Field, Loading, Section } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { queryClient } from '../../lib/session.ts';
import { useReauth } from '../auth/reauth.tsx';
import { useEnvironments, useProject } from './useProject.ts';

function EnvironmentDialog({ environment, onClose }: { environment: Environment | undefined; onClose: () => void }) {
  const { path, projectId } = useProject();
  const withReauth = useReauth();
  const save = useMutation({
    mutationFn: (body: object) =>
      withReauth(() =>
        environment ? api('PATCH', `${path}/environments/${environment.id}`, body) : api('POST', `${path}/environments`, body),
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['project', projectId] });
      onClose();
    },
  });
  return (
    <Dialog title={environment ? `Editar ${environment.name}` : 'Nuevo entorno'} onClose={onClose}>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          save.mutate({ name: data.get('name'), isProtected: data.has('isProtected') });
        }}
      >
        <Field label="Nombre" name="name" defaultValue={environment?.name ?? ''} required maxLength={50} autoComplete="off" />
        <div>
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" name="isProtected" defaultChecked={environment?.isProtected ?? false} aria-describedby="protected-hint" className="size-4 accent-accent" />
            Protegido
          </label>
          <p id="protected-hint" className="mt-1 pl-6 text-muted">
            Solo Owner y Admin acceden a sus valores, y deben confirmar su contraseña para verlos.
          </p>
        </div>
        <ErrorMessage error={save.error} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="primary" busy={save.isPending}>Guardar entorno</Button>
        </div>
      </form>
    </Dialog>
  );
}

export function Environments() {
  const { projectId, path, can } = useProject();
  const environments = useEnvironments(projectId);
  const [editing, setEditing] = useState<Environment | 'new' | null>(null);
  const manages = can('environment.manage');
  if (environments.isPending) return <Loading />;
  return (
    <Section title="Entornos">
      <ErrorMessage error={environments.error} />
      <ul aria-label="Entornos" className="divide-y divide-line rounded-md border border-line bg-surface">
        {environments.data?.map((environment) => (
          <li key={environment.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
            <span className="font-medium">{environment.name}</span>
            {environment.isProtected && <ProtectedBadge />}
            <span className="mr-auto text-muted">{environment.variableCount} variables</span>
            {manages && (
              <>
                <Button aria-label={`Editar ${environment.name}`} onClick={() => setEditing(environment)}>Editar</Button>
                <ConfirmButton
                  label="Eliminar" title={`¿Eliminar ${environment.name}?`} typeToConfirm={environment.name}
                  action={() => api('DELETE', `${path}/environments/${environment.id}`)}
                  onDone={() => queryClient.invalidateQueries({ queryKey: ['project', projectId] })}
                >
                  Se borrarán sus {environment.variableCount} variables y su historial. No se puede deshacer.
                </ConfirmButton>
              </>
            )}
          </li>
        ))}
      </ul>
      {manages && <div><Button onClick={() => setEditing('new')}>Nuevo entorno</Button></div>}
      {editing && <EnvironmentDialog environment={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </Section>
  );
}
