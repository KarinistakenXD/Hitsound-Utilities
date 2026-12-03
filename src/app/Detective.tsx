import { Anchor, Button, Paper, Stack, Table, Text } from "@mantine/core";
import { useMemo, useState } from "react";
import { Mode, modeOf } from "../core/beatmap";
import { driftGroups, missingSampleFiles } from "../core/detective";
import { type Difficulty, guessSource } from "../core/mapset";
import type { CopySelection } from "./Copier";
import { DifficultyLabel, DifficultyPicker, ModeIcon } from "./DifficultyLabel";
import { timestamp } from "./format";
import { MapsetFileLink } from "./MapsetFileLink";
import { SampleDelay } from "./SampleDelay";

interface Finding {
  difficulty: Difficulty;
  kind: "no-note" | "storyboard" | "mismatch" | "file";
  label: string;
  time: number;
  name: string;
}

export function Detective({ dir, active, loaded: { diffs, files }, busy, onResolve }: {
  dir: string;
  active: boolean;
  loaded: { diffs: Difficulty[]; files: string[] };
  busy: boolean;
  onResolve: (selection: CopySelection) => void;
}) {
  const [referenceFile, setReferenceFile] = useState("");
  const [limit, setLimit] = useState(25);
  const guessed = guessSource(diffs.map((difficulty) => difficulty.map));
  const reference = diffs.find((difficulty) => difficulty.file === referenceFile) ??
    (guessed === undefined ? undefined : diffs[guessed]);
  const results = useMemo(() => {
    if (!active) return [];
    const rows: Finding[] = [];
    for (const difficulty of diffs) {
      const { map } = difficulty;
      const mode = modeOf(map);
      if (reference && difficulty !== reference && modeOf(reference.map) === mode && mode !== Mode.Taiko) {
        for (const { kind, label, sounds } of driftGroups(reference.map, map)) {
          for (const { time, name } of sounds) rows.push({ difficulty, kind, label, time, name });
        }
      }
      for (const { time, file } of missingSampleFiles(map, files, { includeSubfolders: false })) {
        rows.push({ difficulty, kind: "file", label: "Missing file", time, name: file });
      }
    }
    const order = { "no-note": 0, mismatch: 1, file: 2, storyboard: 3 };
    return rows.sort((a, b) => order[a.kind] - order[b.kind] || a.time - b.time);
  }, [active, diffs, files, reference]);

  // Ratings can update the difficulty rows without changing the inputs to the audio scan.
  const musicNames = diffs.map(({ map }) => map.general.get("AudioFilename")?.trim().toLowerCase() ?? "").join("\0");
  const samples = useMemo(() => {
    const music = new Set(musicNames.split("\0"));
    return files.filter((file) => /\.(wav|ogg)$/i.test(file) && !music.has(file.toLowerCase()));
  }, [files, musicNames]);

  return (
    <Stack gap="sm">
      <SampleDelay dir={dir} files={samples} active={active} />
      <DifficultyPicker diffs={diffs} value={reference?.file} disabled={busy} onChange={(file) => {
        setReferenceFile(file);
        setLimit(25);
      }} />
      <Stack gap={5}>
        <Text size="sm" fw={600} className="workbench-section-title">Hitsound differences</Text>
        {results.some(({ kind }) => kind === "no-note") && (
          <Text size="xs" c="dimmed">For a missing note, open its difficulty in osu! before using the timestamp.</Text>
        )}
        {!results.length ? (
          <Text size="sm" c="dimmed">
            {reference ? "No differences found by these checks." : "Choose a reference difficulty to compare."}
          </Text>
        ) : (
          <Paper className="workbench-panel" withBorder>
            <Table.ScrollContainer minWidth={570} type="native">
              <Table verticalSpacing={5} fz="sm">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th w="24%">Difficulty</Table.Th>
                    <Table.Th w={54} ta="center">Mode</Table.Th>
                    <Table.Th ta="center">Issue</Table.Th>
                    <Table.Th w={105}>Time</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {results.slice(0, limit).map(({ difficulty, kind, label, time, name }, index) => (
                    <Table.Tr key={index} className="finding-row" data-kind={kind}>
                      <Table.Td><DifficultyLabel difficulty={difficulty} /></Table.Td>
                      <Table.Td><ModeIcon difficulty={difficulty} /></Table.Td>
                      <Table.Td ta="center">
                        <Text size="sm">{label}</Text>
                        {kind === "file" ? <MapsetFileLink dir={dir} file={name} /> :
                          <Text size="xs" c="dimmed" style={{ overflowWrap: "anywhere" }}>{name}</Text>}
                      </Table.Td>
                      <Table.Td>
                        {kind === "no-note" ? (
                          <Anchor size="sm" href={`osu://edit/${timestamp(time)}`}>{timestamp(time)}</Anchor>
                        ) : kind === "mismatch" && reference ? (
                          <>
                            <Text size="xs" c="dimmed">{timestamp(time)}</Text>
                            <Button size="compact-xs" variant="subtle" px={0} disabled={busy} onClick={() =>
                              onResolve({ source: reference.file, target: difficulty.file })}>Resolve this</Button>
                          </>
                        ) : <Text size="xs" c="dimmed">{timestamp(time)}</Text>}
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </Paper>
        )}
        {results.length > limit && (
          <Button size="xs" variant="subtle" w="fit-content" onClick={() => setLimit(limit + 25)}>
            Show more ({results.length - limit} remaining)
          </Button>
        )}
      </Stack>
    </Stack>
  );
}
