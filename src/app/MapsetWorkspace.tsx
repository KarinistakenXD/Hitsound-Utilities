import { Alert, Button, Group, Loader, Stack, Tabs, Text, Title } from "@mantine/core";
import { IconDeviceFloppy, IconFolders, IconScan } from "@tabler/icons-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { type Difficulty, loadDifficulties } from "../core/mapset";
import { readMapset, writeDifficulties } from "./backend";
import { type CopySelection, Copier } from "./Copier";
import { Detective } from "./Detective";
import { coverFile, MapsetCover } from "./MapsetCover";

export function MapsetWorkspace({ dir, revision, tab, setTab, toolbar, externalBusy, onChooseMapset, onLoadingChange, onWritingChange, onWritten }: {
  dir: string;
  revision: number;
  tab: string | null;
  setTab: (value: string | null) => void;
  toolbar: ReactNode;
  externalBusy: boolean;
  onChooseMapset: () => void;
  onLoadingChange: (loading: boolean) => void;
  onWritingChange: (writing: boolean) => void;
  onWritten: () => Promise<void>;
}) {
  const [data, setData] = useState<{ diffs: Difficulty[]; files: string[] } | null>(null);
  const [selection, setSelection] = useState<{ value: CopySelection; revision: number }>();
  const [loading, setLoading] = useState(true);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const readId = useRef(0);
  const reload = useCallback(async () => {
    const id = ++readId.current;
    setLoading(true);
    onLoadingChange(true);
    setError(null);
    try {
      const mapset = await readMapset(dir);
      if (id !== readId.current) return;
      const diffs = loadDifficulties(mapset.osu).sort((a, b) => a.map.hitObjects.length - b.map.hitObjects.length);
      setData({ diffs, files: mapset.files });
      void import("./stars").then(({ rateDifficulties }) => rateDifficulties(diffs)).then((rated) => {
        if (id === readId.current) setData({ diffs: rated, files: mapset.files });
      }).catch(() => {});
    } catch (err) {
      if (id === readId.current) setError(String(err));
    } finally {
      if (id === readId.current) {
        setLoading(false);
        onLoadingChange(false);
      }
    }
  }, [dir, onLoadingChange]);

  useEffect(() => {
    void reload();
    return () => {
      readId.current++;
      onLoadingChange(false);
    };
  }, [reload, revision, onLoadingChange]);

  function reviewCopy(value: CopySelection) {
    setSelection((previous) => ({ value, revision: (previous?.revision ?? 0) + 1 }));
    setTab("copier");
  }

  async function applyCopy(files: { name: string; text: string }[]) {
    setWriting(true);
    onWritingChange(true);
    try {
      const backup = await writeDifficulties(dir, files);
      await reload();
      await onWritten();
      return backup;
    } finally {
      setWriting(false);
      onWritingChange(false);
    }
  }

  if (error) {
    return <Stack p="sm" gap="xs">{toolbar}<Alert color="red" title="Couldn't read this mapset">{error} <Button onClick={reload}>Retry</Button></Alert></Stack>;
  }
  if (!data) return <Group p="sm">{toolbar}<Loader size="sm" aria-label="Reading mapset" /></Group>;
  if (!data.diffs.length) return <Stack p="sm" gap="xs">{toolbar}<Text c="dimmed">No .osu difficulties found in this folder.</Text></Stack>;

  const meta = data.diffs[0]!.map.metadata;
  const image = data.diffs.map(({ map }) => coverFile(map, data.files)).find(Boolean);
  const busy = externalBusy || loading || writing;
  return (
    <Stack gap={0}>
      <section className="workbench-cover" aria-label="Mapset">
        <MapsetCover dir={dir} name={image} revision={revision} />
        <div className="cover-copy">
          <Title order={2} lineClamp={2}>{meta.get("TitleUnicode") || meta.get("Title") || "Untitled mapset"}</Title>
          <Text size="sm" lineClamp={1}>{meta.get("ArtistUnicode") || meta.get("Artist") || "Unknown artist"}</Text>
          <Group gap="xs" mt={6}>
            {toolbar}
            <Text size="xs" className="cover-count">{data.diffs.length} {data.diffs.length === 1 ? "difficulty" : "difficulties"}</Text>
          </Group>
        </div>
      </section>
      <Tabs value={tab} onChange={setTab} keepMountedMode="display-none" variant="unstyled">
        <Group className="workbench-tab-strip" gap={0} wrap="nowrap">
          <Tabs.List className="workbench-tabs" aria-label="Hitsound tools" data-tab={tab}>
            <Tabs.Tab className="workbench-tab" value="copier" leftSection={<IconDeviceFloppy size={15} aria-hidden />}>Copy Hitsound</Tabs.Tab>
            <Tabs.Tab className="workbench-tab" value="detective" leftSection={<IconScan size={15} aria-hidden />}>Detection</Tabs.Tab>
          </Tabs.List>
          <button type="button" className="workbench-tab mapset-trigger" aria-haspopup="dialog" onClick={onChooseMapset}>
            <IconFolders size={15} aria-hidden /> Mapsets
          </button>
        </Group>
        <Tabs.Panel value="copier" p="sm" className={tab === "copier" ? "panel-enter" : undefined}>
          <Copier
            key={selection?.revision ?? 0}
            loaded={data}
            preset={selection?.value}
            busy={busy}
            writing={writing}
            onApply={applyCopy}
          />
        </Tabs.Panel>
        <Tabs.Panel value="detective" p="sm" className={tab === "detective" ? "panel-enter" : undefined}>
          <Detective dir={dir} active={tab === "detective"} loaded={data} busy={busy} onResolve={reviewCopy} />
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}
