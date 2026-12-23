import { NavLink, Outlet, useNavigate } from 'react-router';
import { ErrorMessage, inputClass, Loading } from '../../components/ui.tsx';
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
    <div className="mx-auto max-w-6xl">
      <div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-line">
        <select
          aria-label="Proyecto"
          value={projectId}
          onChange={(event) => navigate(`/proyectos/${event.target.value}`)}
          className={`${inputClass} mb-3 max-w-56 font-medium`}
        >
          {(projects.data ?? [project]).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <nav aria-label="Proyecto" className="flex max-w-full gap-1 self-end overflow-x-auto">
          {[...tabs, ...(can('audit.read') ? [auditTab] : [])].map(({ to, label }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) => `-mb-px border-b-2 px-3 py-2 ${isActive ? 'border-accent font-medium' : 'border-transparent text-muted hover:text-ink'}`}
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
