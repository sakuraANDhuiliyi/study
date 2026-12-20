import { useQuery } from '@tanstack/react-query';
import { api, getCsrf } from '../../api';

export type FocusSummary = {
  todaySeconds: number;
  weekSeconds: number;
  todayMinutes: number;
  weekMinutes: number;
  streakDays: number;
  completedCount: number;
  days: { date: string; seconds: number; minutes: number; completedCount: number }[];
};

export function useFocusSummary(scope: string) {
  return useQuery({
    queryKey: ['focus', scope, getCsrf(), 'summary'],
    queryFn: ({ signal }) => api<FocusSummary>('/focus/summary', { signal }),
    retry: false,
    refetchOnMount: 'always',
  });
}
