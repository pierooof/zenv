import { type Activity, can, type Project, type ProjectListItem } from '@zenv/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ProtectedBadge } from '../../components/ProtectedBadge.tsx';
import { Button, Dialog, ErrorMessage, Field, Loading, PageTitle } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { formatAgo } from '../../lib/format.ts';
import { roleLabels } from '../../lib/labels.ts';
import { queryClient } from '../../lib/session.ts';
import { describe } from '../history/describe.ts';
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

function ProjectEntry({ project }: { project: ProjectListItem }) {
  const { id, name, description, role, environments, lastChangeAt } = project;
  return (
    <li className="py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-1">
        <Link to={`/proyectos/${id}`} className="display block max-w-full min-w-0 truncate py-1 text-2xl sm:text-3xl"><span className="equals-under">{name}</span></Link>
        <span className="text-muted">{roleLabels[role]} · {formatAgo(lastChangeAt)}</span>
      </div>
      {description && <p className="truncate text-muted">{description}</p>}
      <ul aria-label={`Entornos de ${name}`} className="mt-3 divide-y divide-line border-t border-line">
        {environments.map((e) => (
          <li key={e.id}>
            <Link to={`/proyectos/${id}/entornos/${e.id}`} className="group flex flex-wrap items-center justify-between gap-x-6 py-1.5">
              <span className="flex min-w-0 items-center gap-3">
                <span className="truncate py-1.5 font-semibold"><span className="equals-under group-hover:bg-size-[100%_2px]">{e.name}</span></span>
                {e.isProtected && <ProtectedBadge />}
              </span>
              <span className="text-muted">
                {e.variableCount > 0
                  ? `${e.variableCount} ${e.variableCount === 1 ? 'variable' : 'variables'}`
                  : `Vacío${can(role, 'variable.write', e.isProtected) ? ' · Añadir variables' : ''}`}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </li>
  );
}

function RecentActivity() {
  const activity = useQuery({ queryKey: ['projects', 'activity'], queryFn: () => api<Activity>('GET', '/activity') });
  if (!activity.error && !activity.data?.length) return null;
  return (
    <section aria-labelledby="actividad" className="mt-14">
      <h2 id="actividad" className="display mb-4 text-xl">Actividad reciente</h2>
      <ErrorMessage error={activity.error} />
      {!!activity.data?.length && (
        <ul aria-labelledby="actividad" className="sheet divide-y divide-line">
          {activity.data.map((e) => (
            <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-2.5">
              <span className="min-w-0 break-words">
                {e.actor && <span className="font-medium">{e.actor} </span>}
                {describe(e.action, e.metadata)}
              </span>
              <span className="min-w-0 break-words text-muted">
                {[e.project, e.environment].filter(Boolean).map((text) => `${text} · `)}
                <time dateTime={e.createdAt}>{formatAgo(e.createdAt)}</time>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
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
        <>
          <ul className="sheet divide-y divide-line">
            {projects.data.map((p) => <ProjectEntry key={p.id} project={p} />)}
          </ul>
          <RecentActivity />
        </>
      )}
      {creating && <NewProjectDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
