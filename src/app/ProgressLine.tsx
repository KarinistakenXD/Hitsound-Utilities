import type { CSSProperties } from "react";

/** A thin progress bar; `value` is 0–1, and a sheen runs along it while work continues. */
export function ProgressLine({ value, label }: { value: number; label: string }) {
  const clamped = Math.min(1, Math.max(0, value));
  return (
    <div className="progress-line" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)} style={{ "--progress": clamped } as CSSProperties}>
      <div className="progress-line-fill" />
    </div>
  );
}
