import { Loader, Tooltip } from "@mantine/core";
import { IconArchive, IconCheck, IconChevronsUp, IconClock, IconCloudOff, IconDeviceDesktop, IconHeart, IconProgress } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { type OnlineMapsetStatus, onlineMapsetStatus } from "./backend";

const REFRESH_MS = 5 * 60_000;
const STATUS = {
  ranked: [IconChevronsUp, "Ranked", "#8ee0a8"],
  approved: [IconCheck, "Approved", "#8ee0a8"],
  qualified: [IconCheck, "Qualified", "#9bd3ff"],
  pending: [IconClock, "Pending", "#f7cb86"],
  wip: [IconProgress, "Work in progress", "#f7cb86"],
  loved: [IconHeart, "Loved", "#f5a6cf"],
  graveyard: [IconArchive, "Graveyard", "#c4c4cc"],
  local: [IconDeviceDesktop, "Local mapset", "#c4c4cc"],
  unavailable: [IconCloudOff, "Online status unavailable", "#c4c4cc"],
} as const;

export function MapsetStatus({ setId, beatmapId, conflicting }: {
  setId?: number;
  beatmapId?: number;
  conflicting?: boolean;
}) {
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

  if (lookupKey && online?.key !== lookupKey) return <Loader size={14} aria-label="Looking up beatmap status" />;
  const status = conflicting ? "unavailable" : lookupKey ? online?.status ?? "unavailable" : "local";
  const [Icon, label, color] = STATUS[status];
  const description = conflicting ? "Different submitted mapset IDs in this folder" : label;
  return (
    <Tooltip label={description}>
      <span role="img" aria-label={description} tabIndex={0} style={{ display: "inline-flex", flexShrink: 0, color }}>
        <Icon size={17} aria-hidden />
      </span>
    </Tooltip>
  );
}
