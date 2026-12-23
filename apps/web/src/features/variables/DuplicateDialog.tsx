import { useMutation } from '@tanstack/react-query';
import type { CopySummary, Environment } from '@zenv/shared';
import { useState } from 'react';
import { Button, Checkbox, Dialog, ErrorMessage, Field, inputClass } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { queryClient } from '../../lib/session.ts';
import { useReauth } from '../auth/reauth.tsx';
import { useProject } from '../projects/useProject.ts';

type Props = { source: Environment; environments: Environment[]; onClose: () => void };

export function DuplicateDialog({ source, environments, onClose }: Props) {
  const { path, projectId, can } = useProject();
  const withReauth = useReauth();
  const targets = environments.filter((e) => e.id !== source.id && can('variable.write', e.isProtected));
  const [targetId, setTargetId] = useState(targets[0]?.id ?? '');
  const target = targets.find((e) => e.id === targetId);
  const leavesProtection = source.isProtected && target?.isProtected === false;
  const copy = useMutation({
    mutationFn: (body: object) => withReauth(() => api<CopySummary>('POST', `${path}/environments/${source.id}/duplicate`, body)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['project', projectId] }),
  });
  if (copy.data) {
    const { created, updated, skipped } = copy.data;
    return (
      <Dialog title="Copia terminada" onClose={onClose}>
        <p className="mb-4">{created} creadas, {updated} actualizadas y {skipped} sin cambios.</p>
        <div className="flex justify-end"><Button variant="primary" onClick={onClose}>Cerrar</Button></div>
      </Dialog>
    );
  }
  return (
    <Dialog title={`Duplicar ${source.name}`} onClose={onClose}>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          copy.mutate({
            target: target ? { environmentId: target.id, strategy: data.get('strategy') } : { newName: data.get('newName') },
            acceptUnprotected: data.has('acceptUnprotected'),
          });
        }}
      >
        <label className="grid gap-1.5 font-medium">
          Destino
          <select className={`${inputClass} font-normal`} value={targetId} onChange={(event) => setTargetId(event.target.value)}>
            {targets.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            {can('environment.manage') && <option value="">Un entorno nuevo</option>}
          </select>
        </label>
        {target ? (
          <fieldset className="grid gap-2">
            <legend className="mb-1.5 font-medium">Si una variable ya existe</legend>
            <label className="flex gap-2"><input type="radio" name="strategy" value="skip" defaultChecked className="accent-accent" />Conservar la del destino</label>
            <label className="flex gap-2"><input type="radio" name="strategy" value="overwrite" className="accent-accent" />Sobrescribirla con la de {source.name}</label>
          </fieldset>
        ) : (
          <Field label="Nombre del entorno nuevo" name="newName" required maxLength={50} autoComplete="off" />
        )}
        {leavesProtection && (
          <Checkbox
            label="Entiendo que los valores dejarán de estar protegidos" name="acceptUnprotected" required
            hint={`Los Developer podrán leerlos en ${target.name}.`}
          />
        )}
        <ErrorMessage error={copy.error} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="primary" busy={copy.isPending}>Duplicar</Button>
        </div>
      </form>
    </Dialog>
  );
}
