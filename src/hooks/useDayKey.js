export function getDayKey(dayStartHour = 6) {
  const now = new Date();
  const hour = now.getHours();
  const target = hour < dayStartHour
    ? new Date(now.getTime() - 86400000)
    : now;

  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, "0");
  const d = String(target.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
