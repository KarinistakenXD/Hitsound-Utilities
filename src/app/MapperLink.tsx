import { Anchor, Text } from "@mantine/core";
import { useState } from "react";
import { inTauri, openMapperProfile } from "./backend";
import { useLanguage } from "./language";

export function MapperLink({ name }: { name?: string }) {
  const { t } = useLanguage();
  const username = name?.trim();
  const [failed, setFailed] = useState(false);
  if (!username) return null;

  const valid = username !== "." && username !== ".." && !/[\u0000-\u001f\u007f]/.test(username);
  return (
    <Text component="div" size="xs" className="mapper-credit">
      {t("mapset.mappedBy")}{" "}
      {valid ? (
        <Anchor href={`https://osu.ppy.sh/u/${encodeURIComponent(username)}`} target="_blank" rel="noopener noreferrer"
          onClick={(event) => {
            if (!inTauri) return;
            event.preventDefault();
            setFailed(false);
            void openMapperProfile(username).catch(() => setFailed(true));
          }}>
          {username}
        </Anchor>
      ) : username}
      {failed && <span role="status"> · {t("mapset.profileFailed")}</span>}
    </Text>
  );
}
