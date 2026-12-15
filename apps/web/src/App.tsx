import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export function App() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: async () => {
      const { data, error } = await api.GET('/api/health/live');
      if (error || !data) throw new Error('API is unreachable');
      return data;
    },
  });

  return (
    <main style={{ fontFamily: 'system-ui', padding: 24 }}>
      <h1>Lanefold</h1>
      {health.isPending && <p>Connecting…</p>}
      {health.isError && <p role="alert">{health.error.message}</p>}
      {health.data && <p>API status: {health.data.status}</p>}
    </main>
  );
}
