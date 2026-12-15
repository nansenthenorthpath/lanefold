import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '../api/client';
import { useSession } from '../auth/auth-store';

export function useBoards() {
  const { token } = useSession();
  return useQuery({ queryKey: ['boards'], enabled: !!token, queryFn: () => unwrap(api.GET('/api/boards')) });
}
