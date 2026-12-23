import { useQuery } from '@tanstack/react-query';
import type { Variable } from '@zenv/shared';
import { type RefObject, useEffect, useEffectEvent, useRef, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { ProtectedBadge } from '../../components/ProtectedBadge.tsx';
import { Button, ErrorMessage, inputClass, Loading, PageTitle } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { formatAgo } from '../../lib/format.ts';
import { queryClient } from '../../lib/session.ts';
import { useEnvironments, useProject } from '../projects/useProject.ts';
import { DuplicateDialog } from './DuplicateDialog.tsx';
import { SecretValue } from './SecretValue.tsx';
import { ExportDialog, ImportDialog } from './TransferDialogs.tsx';
import { NewVariableDialog } from './VariableDialog.tsx';
import { VariablePanel } from './VariablePanel.tsx';

export function FirstEnvironment() {
  const { projectId } = useProject();
  const environments = useEnvironments(projectId);
  if (environments.isPending) return <Loading />;
  const first = environments.data?.[0];
  if (first) return <Navigate to={`/proyectos/${projectId}/entornos/${first.id}`} replace />;
  return environments.error ? <ErrorMessage error={environments.error} /> : <p className="text-muted">Este proyecto no tiene entornos. Un Admin puede crearlos en Ajustes.</p>;
}

export function EnvironmentPage() {
  const { environmentId = '' } = useParams();
  // La clave descarta búsqueda, detalle y valores mostrados al cambiar de entorno.
  return <EnvironmentView key={environmentId} environmentId={environmentId} />;
}

/** Atajos de la tabla: «/» busca, las flechas recorren los nombres y Escape cierra el detalle. */
function useShortcuts(search: RefObject<HTMLInputElement | null>, close: () => void) {
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target as Element;
    if (target.closest('dialog')) return;
    if (event.key === 'Escape') return close();
    if (target.closest('input, textarea, select')) return;
    const rows = [...document.querySelectorAll<HTMLElement>('[data-row]')];
    const index = rows.indexOf(target as HTMLElement);
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    const next = event.key === '/' ? search.current : step && index >= 0 && rows[index + step];
    if (!next) return;
    event.preventDefault();
    next.focus();
  });
  useEffect(() => {
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}

const cell = 'py-2 pr-4 text-left align-top';

function EnvironmentView({ environmentId }: { environmentId: string }) {
  const navigate = useNavigate();
  const { projectId, path: projectPath, can } = useProject();
  const environments = useEnvironments(projectId);
  const path = `${projectPath}/environments/${environmentId}`;
  const queryKey = ['project', projectId, 'variables', environmentId];
  const variables = useQuery({ queryKey, queryFn: () => api<Variable[]>('GET', `${path}/variables`) });
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'new' | 'duplicate' | 'import' | 'export' | null>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const close = () => {
    document.querySelector<HTMLElement>(`[data-row="${selectedId}"]`)?.focus();
    setSelectedId(null);
  };
  useShortcuts(searchBox, close);

  if (variables.isPending || environments.isPending) return <Loading />;
  const environment = environments.data?.find((e) => e.id === environmentId);
  if (!environment || !variables.data) return <ErrorMessage error={variables.error ?? environments.error ?? new Error('sin entorno')} />;

  const canReveal = can('variable.reveal', environment.isProtected);
  const canWrite = can('variable.write', environment.isProtected);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['project', projectId] });
  const text = search.trim().toLowerCase();
  const visible = variables.data.filter((v) => `${v.name}\n${v.description}`.toLowerCase().includes(text));
  const selected = variables.data.find((v) => v.id === selectedId);

  return (
    <>
      <PageTitle
        title={environment.name}
        actions={
          <>
            {canWrite && <Button onClick={() => setDialog('import')}>Importar</Button>}
            {canReveal && <Button onClick={() => setDialog('export')}>Exportar</Button>}
            {canReveal && <Button onClick={() => setDialog('duplicate')}>Duplicar</Button>}
            {canWrite && <Button variant="primary" onClick={() => setDialog('new')}>Nueva variable</Button>}
          </>
        }
      >
        <span className="flex flex-wrap items-center gap-4">
          <span className="sr-only">Variables de</span>
          <select
            aria-label="Entorno" value={environmentId} className="display picker field-sizing-content max-w-full truncate py-1 pr-[1.6em] underline-offset-8 hover:underline"
            onChange={(event) => navigate(`/proyectos/${projectId}/entornos/${event.target.value}`)}
          >
            {environments.data?.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
          {environment.isProtected && <ProtectedBadge />}
        </span>
      </PageTitle>
      <ErrorMessage error={variables.error} />
      <div className={selected ? 'grid gap-8 items-start lg:grid-cols-[1fr_24rem]' : ''}>
        <div className="min-w-0">
          <input
            ref={searchBox} type="search" aria-label="Buscar por nombre o descripción" placeholder="Buscar por nombre o descripción ( / )"
            className={`${inputClass} mb-5 max-w-md`} value={search} onChange={(event) => setSearch(event.target.value)}
          />
          {visible.length === 0 ? (
            <p className="sheet py-8 text-muted">
              {text ? 'Ninguna variable coincide con la búsqueda.' : 'Este entorno aún no tiene variables.'}
            </p>
          ) : (
            <div className="sheet overflow-x-auto">
              <table className="w-full table-fixed">
                <thead className="border-b border-line text-muted">
                  <tr>
                    <th className={`${cell} w-[44%] sm:w-[34%]`}>Nombre</th><th className={`${cell} w-[38%]`}>Valor</th><th className={`${cell} hidden sm:table-cell`}>Modificada</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {visible.map((v) => (
                    <tr key={v.id} className={v.id === selectedId ? 'bg-hover shadow-[-8px_0_0_var(--hover),inset_8px_0_0_var(--open)] [&>td:first-child]:pl-4' : ''}>
                      <td className={cell}>
                        <button type="button" data-row={v.id} aria-expanded={v.id === selectedId} onClick={() => setSelectedId(v.id)} className="equals-under max-w-full pt-1 text-left break-all font-mono font-semibold">
                          {v.name}
                        </button>
                        {v.description && <span className="block truncate text-muted">{v.description}</span>}
                      </td>
                      <td className={cell}>
                        {v.value === null
                          ? <SecretValue key={v.version} path={`${path}/variables/${v.id}/reveal`} name={v.name} canReveal={canReveal} />
                          : <span className="secret" data-open><code className="block truncate pt-1">{v.value || <span className="text-muted">(vacío)</span>}</code></span>}
                      </td>
                      <td className={`${cell} hidden pt-3 text-muted sm:table-cell`}>{formatAgo(v.updatedAt)} · {v.updatedBy}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <output className="mt-2 block text-muted">{visible.length} {visible.length === 1 ? 'variable' : 'variables'}</output>
        </div>
        {selected && (
          <VariablePanel
            key={selected.id} variable={selected} path={`${path}/variables/${selected.id}`} queryKey={queryKey}
            canReveal={canReveal} canWrite={canWrite} onChanged={refresh} onClose={close}
          />
        )}
      </div>
      {dialog === 'new' && <NewVariableDialog path={path} onSaved={refresh} onClose={() => setDialog(null)} />}
      {dialog === 'import' && <ImportDialog environment={environment} onSaved={refresh} onClose={() => setDialog(null)} />}
      {dialog === 'export' && <ExportDialog environment={environment} onClose={() => setDialog(null)} />}
      {dialog === 'duplicate' && <DuplicateDialog source={environment} environments={environments.data ?? []} onClose={() => setDialog(null)} />}
    </>
  );
}
