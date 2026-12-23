import { type Action, can, type Environment, type Project, type ProjectListItem } from '@zenv/shared';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { api } from '../../lib/api.ts';

export const useProjects = () => useQuery({ queryKey: ['projects'], queryFn: () => api<ProjectListItem[]>('GET', '/projects') });

export const useEnvironments = (projectId: string) =>
  useQuery({
    queryKey: ['project', projectId, 'environments'],
    queryFn: () => api<Environment[]>('GET', `/projects/${projectId}/environments`),
  });

/** Proyecto de la URL. Las claves de consulta empiezan por ['project', id] para invalidarlas juntas. */
export function useProject() {
  const { projectId = '' } = useParams();
  const query = useQuery({ queryKey: ['project', projectId], queryFn: () => api<Project>('GET', `/projects/${projectId}`) });
  const role = query.data?.role;
  return {
    projectId,
    path: `/projects/${projectId}`,
    project: query.data,
    error: query.error,
    /** Solo decide qué se muestra: el servidor vuelve a comprobarlo todo. */
    can: (action: Action, isProtected = false) => role !== undefined && can(role, action, isProtected),
  };
}
