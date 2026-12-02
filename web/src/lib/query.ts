import { QueryClient, QueryCache, useQuery } from '@tanstack/react-query';
import { api, UnauthorizedError } from './api';

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (err) => {
      // Sesión expirada o cookie inválida: volver al login conservando la ruta.
      if (err instanceof UnauthorizedError) {
        queryClient.setQueryData(['me'], null);
      }
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: (n, err) => !(err instanceof UnauthorizedError) && n < 1,
    },
  },
});

export const useApi = <T,>(path: string) => useQuery({ queryKey: [path], queryFn: () => api<T>(path) });
