import { type Me, type PublicConfig } from '@zenv/shared';
import { QueryClient, useQuery } from '@tanstack/react-query';
import { api, ApiError } from './api.ts';

const isUnauthenticated = (error: unknown) => error instanceof ApiError && error.code === 'UNAUTHENTICATED';

export const queryClient: QueryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: (count, error) => !(error instanceof ApiError && error.code !== 'NETWORK_ERROR') && count < 2 },
  },
});

// Si la sesión caduca a mitad de uso, cualquier respuesta 401 devuelve a la pantalla de entrada.
function onError(error: unknown) {
  if (isUnauthenticated(error)) queryClient.setQueryData(['me'], null);
}
queryClient.getQueryCache().config.onError = onError;
queryClient.getMutationCache().config.onError = onError;

export const useMe = () =>
  useQuery({
    queryKey: ['me'],
    queryFn: () =>
      api<Me>('GET', '/me').catch((error: unknown) => {
        if (isUnauthenticated(error)) return null;
        throw error;
      }),
    staleTime: Infinity,
  });

export const useConfig = () =>
  useQuery({ queryKey: ['config'], queryFn: () => api<PublicConfig>('GET', '/config'), staleTime: Infinity });

/** Tras entrar: descarta todo lo de la sesión anterior y carga el usuario. */
export async function refreshSession() {
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'config' && q.queryKey[0] !== 'me' });
  await queryClient.refetchQueries({ queryKey: ['me'], type: 'all' });
}

export function forgetSession() {
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'config' && q.queryKey[0] !== 'me' });
  queryClient.setQueryData(['me'], null);
}
