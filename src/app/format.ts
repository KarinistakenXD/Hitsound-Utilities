// osu! editor timestamp, e.g. 01:23:456. As an osu://edit/ link it jumps the editor there.
export function timestamp(ms: number): string {
  const t = Math.max(0, Math.round(ms));
  const pad = (n: number, w: number) => String(n).padStart(w, "0");
  return `${pad(Math.floor(t / 60000), 2)}:${pad(Math.floor(t / 1000) % 60, 2)}:${pad(t % 1000, 3)}`;
}

export function ago(ms: number, now = Date.now()): string {
  const minutes = Math.round((now - ms) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days < 60 ? `${days} days ago` : new Date(ms).toLocaleDateString();
}
