import { useMutation } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { useReauth } from '../features/auth/reauth.tsx';
import { Button, Dialog, ErrorMessage, Field } from './ui.tsx';

type Props = {
  /** Texto del botón que abre el diálogo y del que confirma. */
  label: string;
  title: string;
  children: ReactNode;
  /** Si se indica, hay que escribirlo para poder confirmar. */
  typeToConfirm?: string;
  action: () => Promise<unknown>;
  onDone: () => unknown;
};

/** Botón de una acción destructiva, con confirmación y contraseña reciente si el servidor la pide. */
export function ConfirmButton({ label, title, children, typeToConfirm, action, onDone }: Props) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const withReauth = useReauth();
  const close = () => {
    setOpen(false);
    setTyped('');
    run.reset();
  };
  const run = useMutation({
    mutationFn: () => withReauth(action),
    onSuccess: async () => {
      close();
      await onDone();
    },
  });
  return (
    <>
      <Button variant="danger" onClick={() => setOpen(true)}>{label}</Button>
      {open && (
        <Dialog title={title} onClose={close}>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              run.mutate();
            }}
          >
            <div>{children}</div>
            {typeToConfirm && (
              <Field label={`Escribe «${typeToConfirm}» para confirmar`} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
            )}
            <ErrorMessage error={run.error} />
            <div className="flex justify-end gap-2">
              <Button onClick={close}>Cancelar</Button>
              <Button type="submit" variant="danger" busy={run.isPending} disabled={typeToConfirm !== undefined && typed !== typeToConfirm}>{label}</Button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}
