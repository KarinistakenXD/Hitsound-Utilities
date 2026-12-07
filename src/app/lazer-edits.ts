import { useEffect, useState } from "react";
import { newLazerEditWatch, watchLazerEdits } from "../core/lazer-edit";
import { lazerEditFolders, type MapsetFolder } from "./backend";

/** How often to look for lazer's Edit externally folders. One temp-folder listing per look. */
export const LAZER_EDIT_POLL_MS = 2_000;

export interface LazerEdits {
  /** Folders lazer has finished copying, newest first. */
  folders: MapsetFolder[];
  /** Of those, the ones that appeared after the app started watching. */
  fresh: ReadonlySet<string>;
}

const NONE: LazerEdits = { folders: [], fresh: new Set() };

/** Watches the temp folder for sets lazer mounts with File → Edit externally. */
export function useLazerEdits(enabled: boolean): LazerEdits {
  const [edits, setEdits] = useState<LazerEdits>(NONE);

  useEffect(() => {
    setEdits(NONE);
    if (!enabled) return;
    let disposed = false;
    const watch = newLazerEditWatch();
    let last = "";
    let timer: number | undefined;

    async function look() {
      try {
        const found = await lazerEditFolders();
        if (disposed) return;
        const { folders, fresh } = watchLazerEdits(watch, found);
        const key = JSON.stringify([folders.map(({ path, saved }) => [path, saved]), [...fresh]]);
        if (key !== last) {
          last = key;
          setEdits({ folders, fresh });
        }
      } catch {
        // The temp folder can be briefly unreadable; the next look tries again.
      } finally {
        if (!disposed) timer = window.setTimeout(look, LAZER_EDIT_POLL_MS);
      }
    }
    void look();

    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [enabled]);

  return edits;
}
