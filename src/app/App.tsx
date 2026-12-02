import { AppShell, Button, Center, Group, Stack, Text, Title } from "@mantine/core";
import { IconFolder } from "@tabler/icons-react";
import { useCallback, useEffect, useState } from "react";
import { defaultSongsFolder, type MapsetFolder, pickFolder, recentMapsets } from "./backend";
import { Copier } from "./Copier";
import { MapsetList } from "./MapsetList";

const SONGS_KEY = "songsFolder";

export function App() {
  const [songs, setSongs] = useState<string | null>(() => localStorage.getItem(SONGS_KEY));
  const [recent, setRecent] = useState<MapsetFolder[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!songs) defaultSongsFolder().then((found) => found && setSongs(found));
  }, [songs]);

  const refresh = useCallback(async () => {
    if (!songs) return;
    try {
      const list = await recentMapsets(songs);
      setRecent(list);
      setError(null);
      // The newest save is almost always the mapset open in the editor.
      setSelected((current) => current ?? list[0]?.path ?? null);
    } catch (e) {
      setError(String(e));
    }
  }, [songs]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function chooseSongs() {
    const picked = await pickFolder("Select your osu! Songs folder");
    if (!picked) return;
    localStorage.setItem(SONGS_KEY, picked);
    setSelected(null);
    setSongs(picked);
  }

  async function chooseMapset() {
    const picked = await pickFolder("Select a mapset folder");
    if (picked) setSelected(picked);
  }

  return (
    <AppShell header={{ height: 52 }} navbar={{ width: 300, breakpoint: 0 }} padding="lg">
      <AppShell.Header px="md">
        <Group h="100%" justify="space-between" wrap="nowrap">
          <Title order={4} fw={600}>
            Hitsound Utilities
          </Title>
          <Button variant="subtle" size="xs" color="gray" leftSection={<IconFolder size={14} />} onClick={chooseSongs}>
            <Text size="xs" truncate maw={420}>
              {songs ?? "Choose Songs folder"}
            </Text>
          </Button>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar>
        <MapsetList
          mapsets={recent}
          selected={selected}
          error={error}
          onSelect={setSelected}
          onRefresh={refresh}
          onOpenFolder={chooseMapset}
        />
      </AppShell.Navbar>

      <AppShell.Main>
        {selected ? (
          <Copier key={selected} dir={selected} onWritten={refresh} />
        ) : (
          <Center h="70vh">
            <Stack align="center" gap="xs">
              <Text c="dimmed">
                {songs ? "No mapsets found in this Songs folder." : "Choose your osu! Songs folder to start."}
              </Text>
              <Button variant="light" onClick={songs ? chooseMapset : chooseSongs}>
                {songs ? "Open a mapset folder" : "Choose Songs folder"}
              </Button>
            </Stack>
          </Center>
        )}
      </AppShell.Main>
    </AppShell>
  );
}
