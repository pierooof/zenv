import { useMutation } from '@tanstack/react-query';
import type { CopySummary, Environment, ImportErrorCode, ImportPreview } from '@zenv/shared';
import { useState } from 'react';
import { Button, Dialog, ErrorMessage, TextArea } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { useReauth } from '../auth/reauth.tsx';
import { useProject } from '../projects/useProject.ts';

const errorText: Record<ImportErrorCode, string> = {
  MISSING_EQUALS: 'falta el signo =',
  INVALID_NAME: 'el nombre no es válido',
  UNCLOSED_QUOTE: 'faltan las comillas de cierre',
  TEXT_AFTER_QUOTE: 'hay texto después de las comillas de cierre',
  INVALID_VALUE: 'el valor es demasiado largo o tiene caracteres no válidos',
  DUPLICATE: 'el nombre está repetido',
  TOO_MANY: 'el archivo supera las 500 variables',
};
const statusText = { NEW: 'Nueva', CHANGED: 'Cambia', UNCHANGED: 'Igual' };
const cell = 'px-3 py-1.5 text-left';

type Props = { environment: Environment; onClose: () => void };

export function ImportDialog({ environment, onSaved, onClose }: Props & { onSaved: () => unknown }) {
  const path = `${useProject().path}/environments/${environment.id}/import`;
  const [content, setContent] = useState('');
  const preview = useMutation({ mutationFn: () => api<ImportPreview>('POST', `${path}/preview`, { content }) });
  const apply = useMutation({
    mutationFn: (strategy: string) => {
      const existing = preview.data?.entries.filter((e) => e.version !== null) ?? [];
      return api<CopySummary>('POST', path, { content, strategy, expectedVersions: Object.fromEntries(existing.map((e) => [e.name, e.version])) });
    },
    onSuccess: onSaved,
  });

  if (apply.data) {
    const { created, updated, skipped } = apply.data;
    return (
      <Dialog title="Importación terminada" onClose={onClose}>
        <p className="mb-4">{created} creadas, {updated} actualizadas y {skipped} sin cambios.</p>
        <div className="flex justify-end"><Button variant="primary" onClick={onClose}>Cerrar</Button></div>
      </Dialog>
    );
  }
  if (preview.data) {
    const { entries, errors, references } = preview.data;
    const back = () => {
      preview.reset();
      apply.reset();
    };
    return (
      <Dialog title={`Importar en ${environment.name}`} onClose={onClose} wide>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            apply.mutate(String(new FormData(event.currentTarget).get('strategy') ?? 'skip'));
          }}
        >
          {errors.length > 0 && (
            <div role="alert" className="text-danger">
              <p className="font-medium">Corrige estas líneas para poder importar:</p>
              <ul className="max-h-40 overflow-auto">
                {errors.map((e) => <li key={`${e.line}-${e.code}`}>Línea {e.line}: {errorText[e.code]}{e.firstLine && ` (ya aparece en la línea ${e.firstLine})`}</li>)}
              </ul>
            </div>
          )}
          {references.length > 0 && (
            <p className="text-warn">Las referencias como {'${VAR}'} se guardan tal cual, sin sustituir (líneas {references.join(', ')}).</p>
          )}
          {entries.length === 0 ? <p className="text-muted">No hay variables en el archivo.</p> : (
            // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- permite desplazar la lista con el teclado
            <section className="max-h-72 overflow-auto rounded-md border border-line" tabIndex={0} aria-label="Variables del archivo">
              <table className="w-full">
                <thead className="border-b border-line text-muted"><tr><th className={cell}>Línea</th><th className={cell}>Nombre</th><th className={cell}>Estado</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {entries.map((e) => (
                    <tr key={e.line}>
                      <td className={`${cell} text-muted`}>{e.line}</td><td className={`${cell} font-mono break-all`}>{e.name}</td>
                      <td className={`${cell} ${e.status === 'UNCHANGED' ? 'text-muted' : 'font-medium'}`}>{statusText[e.status]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
          {entries.some((e) => e.status === 'CHANGED') && (
            <fieldset className="grid gap-2">
              <legend className="mb-1.5 font-medium">Variables que cambian</legend>
              <label className="flex gap-2"><input type="radio" name="strategy" value="skip" defaultChecked className="accent-accent" />Conservar el valor actual</label>
              <label className="flex gap-2"><input type="radio" name="strategy" value="overwrite" className="accent-accent" />Sobrescribir con el del archivo</label>
            </fieldset>
          )}
          <ErrorMessage error={apply.error} />
          <div className="flex justify-end gap-2">
            <Button onClick={back}>Volver</Button>
            <Button type="submit" variant="primary" busy={apply.isPending} disabled={errors.length > 0 || entries.length === 0}>Importar</Button>
          </div>
        </form>
      </Dialog>
    );
  }
  return (
    <Dialog title={`Importar en ${environment.name}`} onClose={onClose} wide>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          preview.mutate();
        }}
      >
        <label className="grid gap-1.5 font-medium">
          Archivo .env
          <input type="file" className="font-normal" onChange={async (event) => setContent((await event.target.files?.[0]?.text()) ?? '')} />
        </label>
        <TextArea label="O pega el contenido" rows={10} value={content} onChange={(event) => setContent(event.target.value)} />
        <ErrorMessage error={preview.error} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="primary" busy={preview.isPending} disabled={!content.trim()}>Revisar</Button>
        </div>
      </form>
    </Dialog>
  );
}

function download(filename: string, content: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

export function ExportDialog({ environment, onClose }: Props) {
  const { path, project } = useProject();
  const withReauth = useReauth();
  const run = useMutation({
    mutationFn: async () => {
      const { content } = await withReauth(() => api<{ content: string }>('POST', `${path}/environments/${environment.id}/export`));
      download(`${project?.name}.${environment.name}.env`.toLowerCase().replaceAll(/[^\w.-]+/g, '-'), content);
    },
    onSuccess: onClose,
  });
  return (
    <Dialog title={`Exportar ${environment.name}`} onClose={onClose}>
      <div className="grid gap-4">
        <p>Se descargará un archivo .env con todos los valores en texto plano. No lo subas a un repositorio y bórralo cuando no lo necesites.</p>
        <ErrorMessage error={run.error} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" busy={run.isPending} onClick={() => run.mutate()}>Descargar</Button>
        </div>
      </div>
    </Dialog>
  );
}
