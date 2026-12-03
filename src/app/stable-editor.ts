import { useEffect, useState } from "react";
import { activeEditorFile, inTauri } from "./backend";

const POLL_MS = 1_000;

export function useStableEditor(songs: string | null) {
  const [live, setLive] = useState<{ songs: string; file: string } | null>(null);
  useEffect(() => {
    if (!songs || !inTauri || !navigator.userAgent.includes("Windows")) return;
    const songsPath = songs;
    let stopped = false;
    let timer: number | undefined;

    async function probe() {
      const file = await activeEditorFile(songsPath).catch(() => null);
      if (stopped) return;
      setLive((current) => {
        if (!file) return null;
        if (current?.songs === songsPath && current.file === file) return current;
        return { songs: songsPath, file };
      });
      timer = window.setTimeout(probe, POLL_MS);
    }

    void probe();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [songs]);
  return live?.songs === songs ? live.file : null;
}
