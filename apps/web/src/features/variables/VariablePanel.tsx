import { useMutation, useQuery } from '@tanstack/react-query';
import type { Variable, VariableVersion } from '@zenv/shared';
import { useEffect, useRef, useState } from 'react';
import { ConfirmButton } from '../../components/confirm.tsx';
import { Button, Checkbox, ErrorMessage, Field, Loading, TextArea } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { formatAgo } from '../../lib/format.ts';
import { CopyButton, SecretValue } from './SecretValue.tsx';
import { textFields } from './VariableDialog.tsx';

type Props = {
  variable: Variable;
  path: string;
  queryKey: string[];
  canReveal: boolean;
  canWrite: boolean;
  onChanged: () => unknown;
  onClose: () => void;
};

export function VariablePanel({ variable, path, queryKey, canReveal, canWrite, onChanged, onClose }: Props) {
  const [editing, setEditing] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const versions = useQuery({
    queryKey: [...queryKey, variable.id, variable.version],
    queryFn: () => api<VariableVersion[]>('GET', `${path}/versions`),
  });
  useEffect(() => heading.current?.focus(), []);
  return (
    <aside
      aria-label={`Detalle de ${variable.name}`}
      className="grid content-start gap-5 rounded-md border border-line bg-surface p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 ref={heading} tabIndex={-1} className="font-mono font-semibold break-all outline-none">{variable.name}</h2>
          <p className="text-muted">{variable.isSensitive ? 'Sensible' : 'No sensible'}</p>
        </div>
        <Button variant="ghost" onClick={onClose}>Cerrar</Button>
      </div>
      {editing ? (
        <EditForm variable={variable} path={path} onDone={async (saved) => {
          if (saved) await onChanged();
          setEditing(false);
        }} />
      ) : (
        <>
          <section className="grid gap-1.5">
            <h3 className="font-medium">Valor</h3>
            {variable.value === null ? (
              // La clave descarta el valor mostrado cuando deja de ser el actual.
              <SecretValue key={variable.version} path={`${path}/reveal`} name={variable.name} canReveal={canReveal} full />
            ) : (
              <span className="grid justify-items-start gap-2">
                <code className="max-h-60 w-full overflow-auto rounded-md border border-line p-2 break-all whitespace-pre-wrap">{variable.value || <span className="text-muted">(vacío)</span>}</code>
                <CopyButton value={variable.value} />
              </span>
            )}
          </section>
          {variable.description && <p className="break-words text-muted">{variable.description}</p>}
          {canWrite && (
            <div className="flex gap-2">
              <Button onClick={() => setEditing(true)}>Editar</Button>
              <ConfirmButton
                label="Eliminar" title={`¿Eliminar ${variable.name}?`} action={() => api('DELETE', path)}
                onDone={async () => {
                  onClose();
                  await onChanged();
                }}
              >
                Desaparecerá de este entorno. Su historial cifrado se borra a los 90 días.
              </ConfirmButton>
            </div>
          )}
        </>
      )}
      <section className="grid gap-1.5">
        <h3 className="font-medium">Versiones</h3>
        {versions.isPending && <Loading />}
        <ErrorMessage error={versions.error} />
        <ul className="divide-y divide-line">
          {versions.data?.map((v) => (
            <li key={v.version} className="flex flex-wrap items-center justify-between gap-x-3 py-1.5">
              <span>v{v.version} <span className="text-muted">· {v.author} · {formatAgo(v.createdAt)}</span></span>
              <SecretValue path={`${path}/versions/${v.version}/reveal`} name={`versión ${v.version}`} canReveal={canReveal} />
            </li>
          ))}
        </ul>
      </section>
    </aside>
  );
}

function EditForm({ variable, path, onDone }: { variable: Variable; path: string; onDone: (saved: boolean) => unknown }) {
  // Un valor sensible no se carga para editar: se deja como está o se sustituye.
  const [replaces, setReplaces] = useState(!variable.masked);
  const save = useMutation({ mutationFn: (body: object) => api('PATCH', path, body), gcTime: 0, onSuccess: () => onDone(true) });
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const { value, description } = textFields(data);
        const isSensitive = data.has('isSensitive');
        save.mutate({
          expectedVersion: variable.version,
          ...(replaces && value !== variable.value && { value }),
          ...(description !== variable.description && { description }),
          ...(isSensitive !== variable.isSensitive && { isSensitive }),
        });
      }}
    >
      {variable.masked && <Checkbox label="Cambiar el valor" checked={replaces} onChange={(event) => setReplaces(event.target.checked)} />}
      {replaces && <TextArea label="Nuevo valor" name="value" rows={4} defaultValue={variable.value ?? ''} />}
      <Field label="Descripción" name="description" maxLength={500} defaultValue={variable.description} autoComplete="off" />
      <Checkbox label="Sensible" name="isSensitive" defaultChecked={variable.isSensitive} />
      <ErrorMessage error={save.error} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" busy={save.isPending}>Guardar</Button>
        <Button onClick={() => onDone(false)}>Cancelar</Button>
      </div>
    </form>
  );
}
