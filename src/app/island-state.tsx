import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

/**
 * Something the title-bar island can show: work in progress, optionally with a 0–1 progress,
 * or a short "done" message that fades after a moment.
 */
export interface IslandActivity {
  label: string;
  /** Shown dimmer after the label, such as "12/37". */
  detail?: string;
  /** 0–1 fills the island; undefined spins while busy. */
  progress?: number;
  tone?: "busy" | "done" | "warn";
}

interface Posted extends IslandActivity {
  id: string;
  at: number;
}

interface IslandState {
  current: Posted | null;
  post: (id: string, activity: IslandActivity | null) => void;
  flash: (activity: IslandActivity, ms?: number) => void;
}

const IslandContext = createContext<IslandState>({ current: null, post: () => {}, flash: () => {} });

const FLASH_MS = 2600;

export function IslandProvider({ children }: { children: ReactNode }) {
  const [posted, setPosted] = useState<Map<string, Posted>>(() => new Map());
  const [flashed, setFlashed] = useState<Posted | null>(null);
  const flashTimer = useRef<number | undefined>(undefined);
  const order = useRef(0);

  const post = useCallback((id: string, activity: IslandActivity | null) => {
    setPosted((previous) => {
      if (!activity && !previous.has(id)) return previous;
      const next = new Map(previous);
      if (activity) next.set(id, { ...activity, id, at: previous.get(id)?.at ?? ++order.current });
      else next.delete(id);
      return next;
    });
  }, []);

  const flash = useCallback((activity: IslandActivity, ms = FLASH_MS) => {
    window.clearTimeout(flashTimer.current);
    setFlashed({ tone: "done", ...activity, id: "flash", at: ++order.current });
    flashTimer.current = window.setTimeout(() => setFlashed(null), ms);
  }, []);

  useEffect(() => () => window.clearTimeout(flashTimer.current), []);

  // A fresh "done" message wins briefly; otherwise the most recently started work shows.
  const current = useMemo(() => {
    const latest = [...posted.values()].sort((a, b) => b.at - a.at)[0] ?? null;
    return flashed && (!latest || flashed.at > latest.at) ? flashed : latest;
  }, [posted, flashed]);

  const value = useMemo(() => ({ current, post, flash }), [current, post, flash]);
  return <IslandContext.Provider value={value}>{children}</IslandContext.Provider>;
}

export const useIsland = () => useContext(IslandContext);

/** Shows `activity` in the island while it is non-null and the caller is mounted. */
export function useIslandActivity(id: string, activity: IslandActivity | null) {
  const { post } = useIsland();
  const key = activity && JSON.stringify(activity);
  useEffect(() => {
    post(id, key ? JSON.parse(key) as IslandActivity : null);
  }, [id, key, post]);
  useEffect(() => () => post(id, null), [id, post]);
}
