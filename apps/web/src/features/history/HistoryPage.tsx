import { useInfiniteQuery } from '@tanstack/react-query';
import type { AuditPage as AuditData, HistoryPage as HistoryData } from '@zenv/shared';
import { useState } from 'react';
import { Button, ErrorMessage, inputClass, Loading, PageTitle } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { formatDate } from '../../lib/format.ts';
import { useEnvironments, useProject } from '../projects/useProject.ts';
import { describe } from './describe.ts';

export const HistoryPage = () => <Events key="history" kind="history" title="Historial" empty="Aún no hay cambios en entornos ni variables." />;
export const AuditPage = () => <Events key="audit" kind="audit" title="Auditoría" empty="No hay eventos." />;

const outcomes = { SUCCESS: null, DENIED: 'Denegado', FAILURE: 'Fallo' };

function Events({ kind, title, empty }: { kind: 'history' | 'audit'; title: string; empty: string }) {
  const { projectId, path } = useProject();
  const environments = useEnvironments(projectId);
  const [environmentId, setEnvironmentId] = useState('');
  const events = useInfiniteQuery({
    queryKey: ['project', projectId, kind, environmentId],
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({ ...(environmentId && { environmentId }), ...(pageParam && { cursor: pageParam }) });
      return api<HistoryData | AuditData>('GET', `${path}/${kind}?${query}`);
    },
    initialPageParam: '',
    getNextPageParam: (page) => page.nextCursor,
  });
  const items = events.data?.pages.flatMap((page): (HistoryData['items'][number] & Partial<AuditData['items'][number]>)[] => page.items);
  return (
    <>
      <PageTitle
        actions={
          <select aria-label="Filtrar por entorno" className={`${inputClass} w-auto`} value={environmentId} onChange={(event) => setEnvironmentId(event.target.value)}>
            <option value="">Todos los entornos</option>
            {environments.data?.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        }
      >
        {title}
      </PageTitle>
      <ErrorMessage error={events.error} />
      {events.isPending && <Loading />}
      {items?.length === 0 && <p className="rounded-md border border-line bg-surface p-6 text-muted">{empty}</p>}
      {!!items?.length && (
        <ul aria-label={title} className="divide-y divide-line rounded-md border border-line bg-surface">
          {items.map((e) => {
            const outcome = e.outcome && outcomes[e.outcome];
            return (
              <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-3 py-2">
                <span className="min-w-0 break-words">
                  {e.actor && <span className="font-medium">{e.actor} </span>}
                  {describe(e.action, e.metadata)}
                  {outcome && <span className="ml-2 font-medium text-danger">{outcome}</span>}
                </span>
                <span className="text-muted">
                  {[e.environment, e.ip].filter(Boolean).map((text) => `${text} · `)}
                  <time dateTime={e.createdAt}>{formatDate(e.createdAt)}</time>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {events.hasNextPage && (
        <div className="mt-4"><Button busy={events.isFetchingNextPage} onClick={() => void events.fetchNextPage()}>Ver anteriores</Button></div>
      )}
    </>
  );
}
