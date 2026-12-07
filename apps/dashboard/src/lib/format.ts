export const formatHour = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'medium' });
}
