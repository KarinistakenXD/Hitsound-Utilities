import { IconAlertTriangle, IconReload } from "@tabler/icons-react";
import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import type { IslandActivity } from "./island-state";
import { reducedMotion } from "./motion";

// A spring with a little overshoot, so the island settles like it has mass.
const SPRING = "cubic-bezier(.3, 1.3, .45, 1)";
const MORPH = { duration: 380, easing: SPRING };
const ENTER_MS = 560;
const LEAVE_MS = 440;

/** Fades the island's content, so the shape can change without the text spilling out. */
function fadeContent(island: HTMLElement, keyframes: Keyframe[], duration: number) {
  for (const child of island.children) child.animate(keyframes, { duration, fill: "both" });
}

/**
 * Wraps whatever the island shows. It arrives as a small circle that stretches into the pill,
 * springs between widths when its content changes, and on leaving pulls back into a circle
 * that shrinks away.
 */
export function IslandMorph({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const settled = useRef<number | null>(null);
  const last = useRef<ReactNode>(null);
  const present = Boolean(children);
  // Keep showing the last content while it leaves; derived during render so nothing blinks out.
  const [leaving, setLeaving] = useState(false);
  const [wasPresent, setWasPresent] = useState(present);
  if (present !== wasPresent) {
    setWasPresent(present);
    setLeaving(!present && settled.current !== null);
  }
  if (present) last.current = children;

  useLayoutEffect(() => {
    const island = root.current?.querySelector<HTMLElement>(".activity-island");
    if (!island) {
      settled.current = null;
      return;
    }
    const quiet = reducedMotion();
    if (leaving) {
      if (quiet) {
        setLeaving(false);
        return;
      }
      for (const animation of island.getAnimations()) animation.cancel();
      const width = island.getBoundingClientRect().width;
      const height = island.getBoundingClientRect().height;
      fadeContent(island, [{ opacity: 1 }, { opacity: 0, offset: .3 }, { opacity: 0 }], LEAVE_MS);
      const leave = island.animate([
        { width: `${width}px`, opacity: 1, transform: "scale(1)" },
        { width: `${height}px`, opacity: 1, transform: "scale(1)", offset: .6, easing: "cubic-bezier(.5, 0, .75, 0)" },
        { width: `${height}px`, opacity: 0, transform: "scale(.3)" },
      ], { duration: LEAVE_MS, easing: "cubic-bezier(.4, 0, .2, 1)", fill: "forwards" });
      leave.onfinish = () => {
        settled.current = null;
        setLeaving(false);
      };
      return;
    }
    const running = island.getAnimations().filter((animation) => animation.id === "island-morph");
    const shown = running.length ? island.getBoundingClientRect().width : settled.current;
    for (const animation of running) animation.cancel();
    const width = island.getBoundingClientRect().width;
    const height = island.getBoundingClientRect().height;
    settled.current = width;
    if (quiet) return;
    if (shown === null) {
      // Arriving: a dot pops in, then stretches into the pill.
      fadeContent(island, [{ opacity: 0 }, { opacity: 0, offset: .45 }, { opacity: 1 }], ENTER_MS);
      island.animate([
        { width: `${height}px`, opacity: 0, transform: "scale(.3)", easing: "cubic-bezier(.2, .9, .3, 1.2)" },
        { width: `${height}px`, opacity: 1, transform: "scale(1)", offset: .32, easing: SPRING },
        { width: `${width}px`, opacity: 1, transform: "scale(1)" },
      ], { duration: ENTER_MS, id: "island-morph" });
      return;
    }
    if (Math.abs(shown - width) < 1) return;
    island.animate([{ width: `${shown}px` }, { width: `${width}px` }], { ...MORPH, id: "island-morph" });
  });

  return (
    <div ref={root} className="island-morph" inert={leaving || undefined}>
      {present ? children : leaving ? last.current : null}
    </div>
  );
}

function ProgressRing({ progress }: { progress: number }) {
  const circumference = 2 * Math.PI * 5;
  return (
    <svg className="island-ring" width="14" height="14" viewBox="0 0 14 14" aria-hidden>
      <circle cx="7" cy="7" r="5" className="island-ring-track" />
      <circle cx="7" cy="7" r="5" className="island-ring-fill"
        strokeDasharray={circumference} strokeDashoffset={circumference * (1 - Math.min(1, Math.max(0, progress)))} />
    </svg>
  );
}

/** A check mark that draws itself in. */
function DrawnCheck() {
  return (
    <svg className="island-check" width="14" height="14" viewBox="0 0 14 14" aria-hidden>
      <circle cx="7" cy="7" r="6" />
      <path d="M4.2 7.3l1.9 1.9 3.8-4" pathLength={1} />
    </svg>
  );
}

/** One activity in the island: label, optional detail, and a progress fill or a done check. */
export function IslandStatus({ activity }: { activity: IslandActivity }) {
  const { label, detail, progress, tone = "busy" } = activity;
  const icon = tone === "done" ? <DrawnCheck />
    : tone === "warn" ? <IconAlertTriangle size={13} aria-hidden />
    : progress !== undefined ? <ProgressRing progress={progress} />
    : <IconReload className="refresh-spinning" size={13} aria-hidden />;
  return (
    <div className="activity-island activity-status island-live" role="status" data-tone={tone}
      data-progress={progress !== undefined || undefined}
      style={progress !== undefined ? { "--island-progress": Math.min(1, Math.max(0, progress)) } as CSSProperties : undefined}>
      {icon}
      <span key={label} className="activity-label island-swap">
        {label}
        {detail && <span className="island-detail">{detail}</span>}
      </span>
    </div>
  );
}
