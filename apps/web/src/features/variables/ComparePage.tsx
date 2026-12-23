import { useQuery } from '@tanstack/react-query';
import type { Comparison, Environment } from '@zenv/shared';
import { useState } from 'react';
import { Checkbox, ErrorMessage, inputClass, Loading, PageTitle } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { useEnvironments, useProject } from '../projects/useProject.ts';

export function ComparePage() {
  const { projectId } = useProject();
  const environments = useEnvironments(projectId);
  if (environments.isPending) return <Loading />;
  if (!environments.data) return <ErrorMessage error={environments.error} />;
  return (
    <>
      <PageTitle>Comparar entornos</PageTitle>
      {environments.data.length < 2 ? <p className="text-muted">Hacen falta al menos dos entornos.</p> : <Comparator environments={environments.data} />}
    </>
  );
}

const cell = 'px-3 py-2 text-left';

function Comparator({ environments }: { environments: Environment[] }) {
  const { projectId, path } = useProject();
  const [left, setLeft] = useState(environments[0]!.id);
  const [right, setRight] = useState(environments[1]!.id);
  const [onlyDifferences, setOnlyDifferences] = useState(false);
  const comparison = useQuery({
    queryKey: ['project', projectId, 'compare', left, right],
    queryFn: () => api<Comparison>('POST', `${path}/environments/compare`, { left, right }),
    enabled: left !== right,
    // Cada comparación queda auditada: no se repite sola.
    refetchOnWindowFocus: false,
  });
  const nameOf = (id: string) => environments.find((e) => e.id === id)?.name;
  const labels = {
    EQUAL: '= Igual',
    DIFFERENT: '≠ Diferente',
    PRESENT_BOTH: 'En ambos',
    MISSING_LEFT: `Falta en ${nameOf(left)}`,
    MISSING_RIGHT: `Falta en ${nameOf(right)}`,
  };
  const rows = comparison.data?.filter((row) => !onlyDifferences || (row.status !== 'EQUAL' && row.status !== 'PRESENT_BOTH'));
  const select = (label: string, value: string, onChange: (id: string) => void) => (
    <select aria-label={label} className={`${inputClass} w-auto`} value={value} onChange={(event) => onChange(event.target.value)}>
      {environments.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
    </select>
  );
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        {select('Primer entorno', left, setLeft)}
        <span aria-hidden="true">↔</span>
        {select('Segundo entorno', right, setRight)}
        <Checkbox label="Solo diferencias" checked={onlyDifferences} onChange={(event) => setOnlyDifferences(event.target.checked)} />
      </div>
      {left === right && <p className="text-muted">Elige dos entornos distintos.</p>}
      <ErrorMessage error={comparison.error} />
      {comparison.isLoading && <Loading />}
      {comparison.data?.some((row) => row.status === 'PRESENT_BOTH') && (
        <p className="text-muted">Tu rol no lee los valores de uno de los entornos, así que solo ves qué variables existen.</p>
      )}
      {rows?.length === 0 && <p className="rounded-md border border-line bg-surface p-6 text-muted">{onlyDifferences ? 'No hay diferencias.' : 'Ninguno de los dos entornos tiene variables.'}</p>}
      {!!rows?.length && (
        <div className="overflow-x-auto rounded-md border border-line bg-surface">
          <table className="w-full">
            <thead className="border-b border-line text-muted">
              <tr><th className={cell}>Nombre</th><th className={cell}>{nameOf(left)}</th><th className={cell}>{nameOf(right)}</th><th className={cell}>Estado</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map(({ name, status }) => (
                <tr key={name}>
                  <td className={`${cell} font-mono font-medium break-all`}>{name}</td>
                  <td className={cell}>{status === 'MISSING_LEFT' ? '—' : 'Presente'}</td>
                  <td className={cell}>{status === 'MISSING_RIGHT' ? '—' : 'Presente'}</td>
                  <td className={`${cell} ${status === 'EQUAL' || status === 'PRESENT_BOTH' ? 'text-muted' : 'font-medium text-warn'}`}>{labels[status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
