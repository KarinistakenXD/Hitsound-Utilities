import { Accordion, Anchor, Button, Paper, Stack, Table, Text } from "@mantine/core";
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
  kind: "no-note" | "nearby" | "background" | "storyboard" | "mismatch" | "file";
  label: string;
  time: number;
  name: string;
  nearbyNoteTime?: number;
}

export function Detective({ dir, active, loaded: { diffs, files }, busy, onOpenEditor, onResolve }: {
  dir: string;
  active: boolean;
  loaded: { diffs: Difficulty[]; files: string[] };
  busy: boolean;
  onOpenEditor: () => void;
  onResolve: (selection: CopySelection) => void;
}) {
  const [referenceFile, setReferenceFile] = useState("");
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
          for (const { time, name, nearbyNoteTime } of sounds) rows.push({ difficulty, kind, label, time, name, nearbyNoteTime });
        }
      }
      for (const { time, file } of missingSampleFiles(map, files, { includeSubfolders: false })) {
        rows.push({ difficulty, kind: "file", label: "Missing file", time, name: file });
      }
    }
    return rows.sort((a, b) => a.time - b.time);
  }, [active, diffs, files, reference]);
  const issues = results.filter(({ kind }) => kind !== "background");
  const background = results.filter(({ kind }) => kind === "background");

  // Ratings can update the difficulty rows without changing the inputs to the audio scan.
  const musicNames = diffs.map(({ map }) => map.general.get("AudioFilename")?.trim().toLowerCase() ?? "").join("\0");
  const samples = useMemo(() => {
    const music = new Set(musicNames.split("\0"));
    return files.filter((file) => /\.(wav|ogg)$/i.test(file) && !music.has(file.toLowerCase()));
  }, [files, musicNames]);

  return (
    <Stack gap="sm">
      <SampleDelay dir={dir} files={samples} active={active} />
      <DifficultyPicker diffs={diffs} value={reference?.file} disabled={busy} onChange={setReferenceFile} />
      <Stack gap={5}>
        <Text size="sm" fw={600} className="workbench-section-title">Hitsound differences ({results.length})</Text>
        {issues.some(({ kind }) => kind === "no-note" || kind === "nearby") && (
          <Text size="xs" c="dimmed">For a missing note, open its difficulty in osu! before using the timestamp.</Text>
        )}
        {issues.length ? (
          <FindingList key={reference?.file} dir={dir} rows={issues} reference={reference}
            busy={busy} onOpenEditor={onOpenEditor} onResolve={onResolve} />
        ) : (
          <Text size="sm" c="dimmed">
            {reference ? "No hitsound issues found by these checks." : "Choose a reference difficulty to compare."}
          </Text>
        )}
        {background.length > 0 && (
          <Accordion variant="contained">
            <Accordion.Item value="background">
              <Accordion.Control>Storyboard sounds without a target note ({background.length})</Accordion.Control>
              <Accordion.Panel>
                <FindingList key={reference?.file} dir={dir} rows={background} reference={reference}
                  busy={busy} onOpenEditor={onOpenEditor} onResolve={onResolve} />
              </Accordion.Panel>
            </Accordion.Item>
          </Accordion>
        )}
      </Stack>
    </Stack>
  );
}

function FindingList({ dir, rows, reference, busy, onOpenEditor, onResolve }: {
  dir: string;
  rows: Finding[];
  reference?: Difficulty;
  busy: boolean;
  onOpenEditor: () => void;
  onResolve: (selection: CopySelection) => void;
}) {
  const [limit, setLimit] = useState(25);
  return (
    <>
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
              {rows.slice(0, limit).map(({ difficulty, kind, label, time, name, nearbyNoteTime }, index) => (
                <Table.Tr key={index} className="finding-row" data-kind={kind}>
                  <Table.Td><DifficultyLabel difficulty={difficulty} /></Table.Td>
                  <Table.Td><ModeIcon difficulty={difficulty} /></Table.Td>
                  <Table.Td ta="center">
                    <Text size="sm">{label}</Text>
                    {kind === "file" ? <MapsetFileLink dir={dir} file={name} /> :
                      <Text size="xs" c="dimmed" style={{ overflowWrap: "anywhere" }}>{name}</Text>}
                  </Table.Td>
                  <Table.Td>
                    {kind === "no-note" || kind === "nearby" ? (
                      <>
                        <Anchor size="sm" href={`osu://edit/${timestamp(time)}`} onClick={onOpenEditor}>{timestamp(time)}</Anchor>
                        {nearbyNoteTime !== undefined && (
                          <Text size="xs" c="dimmed">Note at {timestamp(nearbyNoteTime)}</Text>
                        )}
                      </>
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
      {rows.length > limit && (
        <Button size="xs" variant="subtle" w="fit-content" onClick={() => setLimit(limit + 25)}>
          Show more ({rows.length - limit} remaining)
        </Button>
      )}
    </>
  );
}
