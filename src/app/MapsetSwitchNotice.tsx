import { IconArrowUpRight } from "@tabler/icons-react";

export function MapsetSwitchNotice({ live, name, onGo }: { live: boolean; name: string; onGo: () => void }) {
  const label = live ? "Return to current mapset" : "Return to latest saved mapset";
  return (
    <div className="activity-island activity-switch">
      <button type="button" title={name} onClick={onGo}>
        <IconArrowUpRight size={14} aria-hidden />
        <span className="activity-label">{label}</span>
      </button>
    </div>
  );
}
