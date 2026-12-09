export function formatLastSeen(lastSeen?: number, now = Date.now()): string {
  if (!lastSeen || !Number.isFinite(lastSeen) || lastSeen <= 0) {
    return 'Offline';
  }

  const diffMs = Math.max(0, now - lastSeen);
  if (diffMs < 60_000) {
    return 'Last seen just now';
  }
  if (diffMs < 3_600_000) {
    const mins = Math.floor(diffMs / 60_000);
    return `Last seen ${mins}m ago`;
  }

  const date = new Date(lastSeen);
  const nowDate = new Date(now);
  const startOfToday = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
  ).getTime();
  const startOfDate = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  ).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / 86_400_000);
  const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  if (diffDays === 0) {
    return `Last seen today at ${timeStr}`;
  }
  if (diffDays === 1) {
    return `Last seen yesterday at ${timeStr}`;
  }
  if (diffDays > 1 && diffDays < 7) {
    const weekday = date.toLocaleDateString([], { weekday: 'short' });
    return `Last seen ${weekday} at ${timeStr}`;
  }
  const dateStr = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `Last seen ${dateStr}`;
}
