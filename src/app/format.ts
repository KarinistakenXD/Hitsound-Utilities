// osu! editor timestamp, e.g. 01:23:456. As an osu://edit/ link it jumps the editor there.
export function timestamp(ms: number): string {
  const t = Math.max(0, Math.round(ms));
  const pad = (n: number, w: number) => String(n).padStart(w, "0");
  return `${pad(Math.floor(t / 60000), 2)}:${pad(Math.floor(t / 1000) % 60, 2)}:${pad(t % 1000, 3)}`;
}

/** How long ago, such as "5 min. ago", in the given language. */
export function ago(ms: number, locale: string, now = Date.now()): string {
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
  const minutes = Math.round((now - ms) / 60000);
  if (minutes < 60) return relative.format(-minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (hours < 24) return relative.format(-hours, "hour");
  const days = Math.round(hours / 24);
  return days < 60 ? relative.format(-days, "day") : new Date(ms).toLocaleDateString(locale);
}
