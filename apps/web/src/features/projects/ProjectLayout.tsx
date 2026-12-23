import { NavLink, Outlet, useNavigate } from 'react-router';
import { ErrorMessage, pickerClass, Loading } from '../../components/ui.tsx';
import { useProject, useProjects } from './useProject.ts';

const tabs = [
  { to: 'entornos', label: 'Variables' },
  { to: 'comparar', label: 'Comparar' },
  { to: 'historial', label: 'Historial' },
  { to: 'miembros', label: 'Miembros' },
  { to: 'ajustes', label: 'Ajustes' },
] as const;
const auditTab = { to: 'auditoria', label: 'Auditoría' };

export function ProjectLayout() {
  const { project, projectId, error, can } = useProject();
  const projects = useProjects();
  const navigate = useNavigate();
  if (error) return <ErrorMessage error={error} />;
  if (!project) return <Loading />;
  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-10 flex flex-wrap items-center gap-x-8 gap-y-4">
        <select
          aria-label="Proyecto"
          value={projectId}
          onChange={(event) => navigate(`/proyectos/${event.target.value}`)}
          className={`${pickerClass} max-w-64 font-semibold`}
        >
          {(projects.data ?? [project]).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <nav aria-label="Proyecto" className="flex flex-wrap gap-x-6 gap-y-1 pt-2">
          {[...tabs, ...(can('audit.read') ? [auditTab] : [])].map(({ to, label }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) => `equals-under shrink-0 ${isActive ? 'font-semibold' : 'text-muted hover:text-ink'}`}
            >
              {label}
            </NavLink>
          ))}
        </nav>
      </div>
      <Outlet key={projectId} />
    </div>
  );
}
