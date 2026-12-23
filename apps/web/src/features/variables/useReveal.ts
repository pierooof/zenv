import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.ts';
import { useReauth } from '../auth/reauth.tsx';

const VISIBLE_MS = 30_000;

/** Pide un valor y lo olvida a los 30 segundos. Vive en el componente: nunca llega a la caché de consultas. */
export function useReveal(path: string) {
  const withReauth = useReauth();
  const [value, setValue] = useState<string | null>(null);
  const reveal = useMutation({
    mutationFn: async () => setValue((await withReauth(() => api<{ value: string }>('POST', path))).value),
  });
  useEffect(() => {
    if (value === null) return;
    const timer = setTimeout(() => setValue(null), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return { value, show: () => reveal.mutate(), hide: () => setValue(null), busy: reveal.isPending, error: reveal.error };
}
