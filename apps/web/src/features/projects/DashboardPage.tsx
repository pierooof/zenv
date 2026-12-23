import type { Project } from '@zenv/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button, Dialog, ErrorMessage, Field, Loading, PageTitle } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { formatAgo } from '../../lib/format.ts';
import { roleLabels } from '../../lib/labels.ts';
import { queryClient } from '../../lib/session.ts';
import { useProjects } from './useProject.ts';

function NewProjectDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const create = useMutation({
    mutationFn: (body: object) => api<Project>('POST', '/projects', body),
    onSuccess: async ({ id }) => {
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      await navigate(`/proyectos/${id}`);
    },
  });
  return (
    <Dialog title="Nuevo proyecto" onClose={onClose}>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate(Object.fromEntries(new FormData(event.currentTarget)));
        }}
      >
        <Field label="Nombre" name="name" required maxLength={100} autoComplete="off" />
        <Field label="Descripción" name="description" maxLength={500} autoComplete="off" />
        <p className="text-muted">Se crea con Development, Staging y Production. Production queda protegido.</p>
        <ErrorMessage error={create.error} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="primary" busy={create.isPending}>Crear proyecto</Button>
        </div>
      </form>
    </Dialog>
  );
}

export function DashboardPage() {
  const projects = useProjects();
  const [creating, setCreating] = useState(false);
  if (projects.isPending) return <Loading />;
  return (
    <div className="mx-auto max-w-7xl">
      <PageTitle actions={<Button variant="primary" onClick={() => setCreating(true)}>Nuevo proyecto</Button>}>Proyectos</PageTitle>
      <ErrorMessage error={projects.error} />
      {projects.data?.length === 0 && (
        <p className="sheet py-8 text-muted">
          Aún no tienes proyectos. Crea uno para guardar sus variables, o acepta una invitación desde tu correo.
        </p>
      )}
      {!!projects.data?.length && (
        <ul className="sheet divide-y divide-line">
          {projects.data.map((p) => (
            <li key={p.id}>
              <Link to={`/proyectos/${p.id}`} className="group grid gap-x-8 gap-y-2 py-5 sm:grid-cols-[1fr_auto_10rem] sm:items-center">
                <span className="min-w-0">
                  <span className="display block truncate py-1 text-2xl sm:text-3xl"><span className="equals-under group-hover:bg-size-[100%_2px]">{p.name}</span></span>
                  {p.description && <span className="block truncate text-muted">{p.description}</span>}
                </span>
                <span className="text-muted">{p.environmentCount} entornos · {roleLabels[p.role]}</span>
                <span className="text-muted sm:w-40 sm:text-right">{formatAgo(p.lastChangeAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {creating && <NewProjectDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
