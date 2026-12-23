import { useMutation } from '@tanstack/react-query';
import { createContext, type ReactNode, useCallback, useContext, useState } from 'react';
import { Button, Dialog, ErrorMessage, Field } from '../../components/ui.tsx';
import { api, ApiError } from '../../lib/api.ts';

type WithReauth = <T>(action: () => Promise<T>) => Promise<T>;
const ReauthContext = createContext<WithReauth>((action) => action());

/** Ejecuta una acción; si el servidor pide la contraseña, la solicita y repite. */
export const useReauth = () => useContext(ReauthContext);

export function ReauthProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<{ done: () => void; cancel: () => void } | null>(null);
  const withReauth = useCallback<WithReauth>(async (action) => {
    try {
      return await action();
    } catch (error) {
      if (!(error instanceof ApiError && error.code === 'REAUTH_REQUIRED')) throw error;
      await new Promise<void>((resolve, reject) => setPending({ done: resolve, cancel: () => reject(error) }));
      return action();
    }
  }, []);
  const confirm = useMutation({
    mutationFn: (password: string) => api('POST', '/auth/reauthenticate', { password }),
    onSuccess: () => {
      pending?.done();
      setPending(null);
    },
  });
  const cancel = () => {
    pending?.cancel();
    setPending(null);
    confirm.reset();
  };
  return (
    <ReauthContext value={withReauth}>
      {children}
      {pending && (
        <Dialog title="Confirma que eres tú" onClose={cancel}>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              confirm.mutate(String(new FormData(event.currentTarget).get('password')));
            }}
          >
            <Field label="Contraseña" name="password" type="password" autoComplete="current-password" required hint="No volveremos a pedirla durante 10 minutos." />
            <ErrorMessage error={confirm.error} />
            <div className="flex justify-end gap-2">
              <Button onClick={cancel}>Cancelar</Button>
              <Button type="submit" variant="primary" busy={confirm.isPending}>Continuar</Button>
            </div>
          </form>
        </Dialog>
      )}
    </ReauthContext>
  );
}
