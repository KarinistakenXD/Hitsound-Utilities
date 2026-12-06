import { IconArrowUpRight } from "@tabler/icons-react";
import { useLanguage } from "./language";

export function MapsetSwitchNotice({ live, name, onGo }: { live: boolean; name: string; onGo: () => void }) {
  const { t } = useLanguage();
  const label = live ? t("notice.returnCurrent") : t("notice.returnLatest");
  return (
    <div className="activity-island activity-switch">
      <button type="button" title={name} onClick={onGo}>
        <IconArrowUpRight size={14} aria-hidden />
        <span className="activity-label">{label}</span>
      </button>
    </div>
  );
}
