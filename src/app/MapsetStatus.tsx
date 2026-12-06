import { Loader, Tooltip } from "@mantine/core";
import { useEffect, useState } from "react";
import { type OnlineMapsetStatus, onlineMapsetStatus } from "./backend";
import { useLanguage } from "./language";

const REFRESH_MS = 5 * 60_000;
// A solid pill like the website's status badge: short name, fill and text colour.
const DARK = "#22201f";
const STATUS = {
  ranked: ["Ranked", "#b3ff66", DARK],
  approved: ["Approved", "#b3ff66", DARK],
  qualified: ["Qualified", "#66ccff", DARK],
  pending: ["Pending", "#ffd966", DARK],
  wip: ["WIP", "#ff9966", DARK],
  loved: ["Loved", "#ff66ab", DARK],
  graveyard: ["Graveyard", "#111111", "#8a8a8a"],
  local: ["Local", "#ff8c1a", DARK],
  unavailable: ["Unknown", "#3a3a40", "#c4c4cc"],
} as const;

export function MapsetStatus({ setId, beatmapId, conflicting }: {
  setId?: number;
  beatmapId?: number;
  conflicting?: boolean;
}) {
  const { t } = useLanguage();
  const lookupKey = setId ? `set:${setId}` : beatmapId ? `map:${beatmapId}` : null;
  const [online, setOnline] = useState<{ key: string; status: OnlineMapsetStatus | null }>();

  useEffect(() => {
    if (!lookupKey) return;
    const key = lookupKey;
    let active = true;
    let timer: number | undefined;

    async function update() {
      const status = await onlineMapsetStatus(setId, beatmapId).catch(() => null);
      if (!active) return;
      setOnline({ key, status });
      timer = window.setTimeout(update, REFRESH_MS);
    }

    void update();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [lookupKey, setId, beatmapId]);

  if (lookupKey && online?.key !== lookupKey) return <Loader size={14} aria-label={t("status.looking")} />;
  const status = conflicting ? "unavailable" : lookupKey ? online?.status ?? "unavailable" : "local";
  const [name, fill, text] = STATUS[status];
  // Status names stay as osu! shows them; the descriptions are translated.
  const description = conflicting ? t("status.conflicting") : t(`status.${status}`);
  return (
    <Tooltip label={description}>
      <span role="img" aria-label={description} tabIndex={0} className="mapset-status-pill"
        style={{ background: fill, color: text }}>
        {name}
      </span>
    </Tooltip>
  );
}
