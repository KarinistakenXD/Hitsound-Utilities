import { Accordion, Badge, Group, Paper, ScrollArea, Stack, Table, Text } from "@mantine/core";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Difficulty } from "../core/mapset";
import { describeSample, formatBytes, isSampleUsed, type SampleHint, type SampleInfo, sampleHints, sizeSummary, usedSampleStems } from "../core/sample-size";
import { readMapsetMedia } from "./backend";
import { useLanguage } from "./language";

interface Row extends SampleInfo {
  hints: SampleHint[];
  unreadable?: boolean;
}


export function Optimize({ dir, active, loaded }: {
  dir: string;
  active: boolean;
  loaded: { diffs: Difficulty[]; files: string[] } | null;
}) {
  const { t } = useLanguage();
  const [rows, setRows] = useState<Row[] | null>(null);
  const scanned = useRef<unknown>(null);
  const diffs = loaded?.diffs;
  const files = loaded?.files;

  const used = useMemo(() => usedSampleStems(diffs?.map(({ map }) => map) ?? []), [diffs]);
  // Ratings replace the difficulty list without changing its files, so key the scan on the song names.
  const musicNames = (diffs ?? []).map(({ map }) =>
    map.general.get("AudioFilename")?.trim().replaceAll("\\", "/").replace(/^(?:\.\/)+/, "").toLowerCase() ?? "").join("\0");
  const samples = useMemo(() => {
    const music = new Set(musicNames.split("\0"));
    return (files ?? []).filter((file) => /\.(wav|ogg)$/i.test(file) && !music.has(file.toLowerCase()));
  }, [files, musicNames]);
  const hasOsb = files?.some((file) => /\.osb$/i.test(file)) ?? false;

  useEffect(() => {
    if (!active || !files || scanned.current === samples) return;
    let current = true;
    setRows(null);
    const read = async () => {
      const found: Row[] = [];
      let next = 0;
      // A few reads at a time, as Sample delay does, so a large mapset does not queue every file.
      await Promise.all(Array.from({ length: Math.min(samples.length, 4) }, async () => {
        while (current && next < samples.length) {
          const file = samples[next++]!;
          try {
            const bytes = new Uint8Array(await readMapsetMedia(dir, file));
            found.push({ ...describeSample(file, bytes), hints: sampleHints(bytes) });
          } catch {
            found.push({ file, size: 0, format: "unknown", hints: [], unreadable: true });
          }
        }
      }));
      if (current) {
        found.sort((a, b) => b.size - a.size || a.file.localeCompare(b.file));
        scanned.current = samples;
        setRows(found);
      }
    };
    void read();
    return () => { current = false; };
  }, [active, dir, files, samples]);

  const summary = rows && sizeSummary(rows.filter((row) => !row.unreadable), used);

  function describeFormat(row: Row) {
    if (row.format === "unknown") return row.unreadable ? t("optimize.unreadable") : "—";
    const parts = [row.format.toUpperCase()];
    if (row.bits) parts.push(`${row.bits}-bit${row.encoding === "float" ? " float" : ""}`);
    if (row.rate) parts.push(`${(row.rate / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} kHz`);
    if (row.channels) parts.push(row.channels === 1 ? t("optimize.mono") : row.channels === 2 ? t("optimize.stereo") : `${row.channels} ch`);
    return parts.join(" · ");
  }

  return (
    <Stack gap="sm">
      <Accordion variant="separated" defaultValue="sizes">
        <Accordion.Item value="sizes" className="workbench-check">
          <Accordion.Control>
            <Group justify="space-between" gap="xs">
              <Text size="sm" fw={600}>{t("optimize.title")}</Text>
              <Badge variant="light" color="gray">{summary ? formatBytes(summary.total) : t("optimize.scanning")}</Badge>
            </Group>
          </Accordion.Control>
          <Accordion.Panel>
            <Stack gap={6}>
              {!rows ? <Text size="sm" c="dimmed" role="status">{t("optimize.scanning")}</Text>
                : rows.length === 0 ? <Text size="sm" c="dimmed">{t("optimize.empty")}</Text> : (
                  <>
                    {summary && (
                      <Group gap="md">
                        <Text size="xs" c="dimmed">{t("optimize.used", { size: formatBytes(summary.used) })}</Text>
                        {summary.unusedCount > 0 && (
                          <Text size="xs" c="dimmed">{t("optimize.unused", { size: formatBytes(summary.unused), count: summary.unusedCount })}</Text>
                        )}
                      </Group>
                    )}
                    <Paper className="workbench-panel" withBorder>
                      {/* A fixed height keeps long keysound sets from stretching the page. */}
                      <ScrollArea.Autosize mah={300} type="auto">
                        <Table verticalSpacing={6} highlightOnHover stickyHeader miw={520}>
                          <Table.Thead>
                            <Table.Tr>
                              <Table.Th>{t("optimize.column.file")}</Table.Th>
                              <Table.Th>{t("optimize.column.format")}</Table.Th>
                              <Table.Th ta="right">{t("optimize.column.size")}</Table.Th>
                              <Table.Th>{t("optimize.column.notes")}</Table.Th>
                            </Table.Tr>
                          </Table.Thead>
                          <Table.Tbody>
                            {rows.map((row) => (
                              <Table.Tr key={row.file}>
                                <Table.Td><Text size="sm" style={{ overflowWrap: "anywhere" }}>{row.file}</Text></Table.Td>
                                <Table.Td><Text size="xs" c="dimmed">{describeFormat(row)}</Text></Table.Td>
                                <Table.Td ta="right"><Text size="sm" style={{ whiteSpace: "nowrap" }}>{row.unreadable ? "—" : formatBytes(row.size)}</Text></Table.Td>
                                <Table.Td>
                                  <Group gap={4}>
                                    {!isSampleUsed(row.file, used) && <Badge size="sm" variant="light" color="gray">{t("optimize.hint.unused")}</Badge>}
                                    {row.hints.map((hint) => (
                                      <Badge key={hint} size="sm" variant="light" color="orange">{t(`optimize.hint.${hint}`)}</Badge>
                                    ))}
                                  </Group>
                                </Table.Td>
                              </Table.Tr>
                            ))}
                          </Table.Tbody>
                        </Table>
                      </ScrollArea.Autosize>
                    </Paper>
                    {hasOsb && <Text size="xs" c="dimmed">{t("optimize.osbNote")}</Text>}
                  </>
                )}
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>
      </Accordion>
      <Text size="xs" c="dimmed">{t("optimize.readOnly")}</Text>
    </Stack>
  );
}
