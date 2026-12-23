import { useMutation } from '@tanstack/react-query';
import { VARIABLE_NAME } from '@zenv/shared';
import { Button, Checkbox, Dialog, ErrorMessage, Field, TextArea } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';

export function NewVariableDialog({ path, onSaved, onClose }: { path: string; onSaved: () => unknown; onClose: () => void }) {
  const create = useMutation({
    mutationFn: (body: object) => api('POST', `${path}/variables`, body),
    // El valor no debe quedarse en la memoria de la consulta.
    gcTime: 0,
    onSuccess: async () => {
      await onSaved();
      onClose();
    },
  });
  return (
    <Dialog title="Nueva variable" onClose={onClose}>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          create.mutate({ ...textFields(data), name: data.get('name'), isSensitive: data.has('isSensitive') });
        }}
      >
        <Field
          label="Nombre" name="name" required maxLength={255} pattern={VARIABLE_NAME.source.slice(1, -1)} className="font-mono"
          autoComplete="off" spellCheck={false} hint="Letras, números y guiones bajos. No se puede cambiar después."
        />
        <TextArea label="Valor" name="value" rows={3} />
        <Field label="Descripción" name="description" maxLength={500} autoComplete="off" />
        <Checkbox label="Sensible" name="isSensitive" defaultChecked hint="Oculta en el listado; cada lectura queda registrada." />
        <ErrorMessage error={create.error} />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="primary" busy={create.isPending}>Crear variable</Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Los formularios envían los saltos de línea como CRLF; los valores deben conservar LF. */
export const textFields = (data: FormData) => ({
  value: String(data.get('value') ?? '').replaceAll('\r\n', '\n'),
  description: String(data.get('description') ?? ''),
});
