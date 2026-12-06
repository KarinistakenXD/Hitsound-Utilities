import { useSyncExternalStore } from "react";

/** "system" follows the OS reduced-motion setting; the others override it. */
export type MotionSetting = "system" | "full" | "reduced";

const MOTION_KEY = "motion";
const query = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
const listeners = new Set<() => void>();

const parse = (value: string | null): MotionSetting => (value === "full" || value === "reduced" ? value : "system");
let setting: MotionSetting = parse(typeof localStorage === "undefined" ? null : localStorage.getItem(MOTION_KEY));

/** Whether animations should be kept to a minimum right now. */
export const reducedMotion = () => setting === "reduced" || (setting === "system" && Boolean(query?.matches));

// The stylesheet keys its reduced versions off this attribute rather than the media query.
function apply() {
  if (typeof document !== "undefined") document.documentElement.toggleAttribute("data-reduce-motion", reducedMotion());
  for (const listener of listeners) listener();
}

query?.addEventListener("change", apply);
apply();

export function setMotion(next: MotionSetting) {
  setting = next;
  localStorage.setItem(MOTION_KEY, next);
  apply();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const useMotionSetting = () => useSyncExternalStore(subscribe, () => setting);
export const useReducedMotion = () => useSyncExternalStore(subscribe, reducedMotion);
