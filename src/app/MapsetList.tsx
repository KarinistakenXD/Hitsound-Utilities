import { Button, NavLink, ScrollArea, Stack, Text } from "@mantine/core";
import { IconFolderOpen } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { parseBeatmap } from "../core/beatmap";
import { type MapsetFolder, readMapset } from "./backend";
import { ago } from "./format";
import { coverFile, MapsetCover } from "./MapsetCover";

interface Props {
  mapsets: MapsetFolder[];
  selected: string | null;
  error: string | null;
  busy: boolean;
  onSelect: (path: string) => void;
  onOpenFolder: () => void;
}

export function MapsetList({ mapsets, selected, error, busy, onSelect, onOpenFolder }: Props) {
  return (
    <Stack gap="xs">
      <ScrollArea.Autosize mah={280} type="auto">
        {error && (
          <Text size="sm" c="red" px="sm">
            {error}
          </Text>
        )}
        {!mapsets.length && <Text size="sm" c="dimmed">No recent mapsets. Browse to a mapset folder.</Text>}
        <Stack gap={6}>
          {mapsets.map((mapset) => (
            <MapsetCard key={mapset.path} mapset={mapset} active={mapset.path === selected}
              busy={busy} onSelect={onSelect} />
          ))}
        </Stack>
      </ScrollArea.Autosize>

      <Button w="fit-content" size="xs" variant="default" disabled={busy} leftSection={<IconFolderOpen size={16} />} onClick={onOpenFolder}>
        Browse mapset folder
      </Button>
    </Stack>
  );
}

function MapsetCard({ mapset: { name, path, saved }, active, busy, onSelect }: {
  mapset: MapsetFolder;
  active: boolean;
  busy: boolean;
  onSelect: (path: string) => void;
}) {
  const card = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<{ title?: string; artist?: string; image?: string }>();
  useEffect(() => {
    const node = card.current;
    if (!node) return;
    let live = true;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
      observer.disconnect();
      void readMapset(path).then(({ files, osu }) => {
        if (!live) return;
        const details: NonNullable<typeof preview> = {};
        for (const { text } of osu) {
          const map = parseBeatmap(text);
          details.title ??= map.metadata.get("TitleUnicode") || map.metadata.get("Title");
          details.artist ??= map.metadata.get("ArtistUnicode") || map.metadata.get("Artist");
          details.image ??= coverFile(map, files);
          if (details.title && details.artist && details.image) break;
        }
        setPreview(details);
      }).catch(() => {});
    });
    observer.observe(node);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [path, saved]);

  return (
    <div ref={card} className="mapset-choice" data-current={active || undefined}>
      <MapsetCover dir={path} name={preview?.image} revision={saved} />
      <NavLink component="button" type="button" active={active} disabled={busy} className="mapset-choice-button"
        aria-current={active ? "true" : undefined}
        label={<Text size="sm" fw={600} lineClamp={2}>{preview?.title ?? name}</Text>}
        description={preview?.artist ? `${preview.artist} · ${ago(saved)}` : ago(saved)}
        onClick={() => onSelect(path)} />
    </div>
  );
}
