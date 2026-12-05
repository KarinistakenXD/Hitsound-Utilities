import { Accordion, Badge, Group, ScrollArea, Stack, Text } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import { DELAY_TARGET_MS, estimateOnsetMs } from "../core/sample-delay";
import { readMapsetMedia } from "./backend";
import { MapsetFileLink } from "./MapsetFileLink";

interface ScanResult {
  warnings: { file: string; ms: number }[];
  unread: number;
}

export function SampleDelay({ dir, files, active, readMedia }: {
  dir?: string;
  files: string[];
  active: boolean;
  readMedia?: (name: string) => Promise<ArrayBuffer>;
}) {
  const [result, setResult] = useState<ScanResult | null>(null);
  const completed = useRef<string[] | undefined>(undefined);
  useEffect(() => {
    if (!active || completed.current === files) return;
    const read = readMedia ?? (dir ? (name: string) => readMapsetMedia(dir, name) : null);
    if (!read) return;
    let current = true;
    setResult(null);

    const scan = async () => {
      const warnings: ScanResult["warnings"] = [];
      let unread = 0;
      let next = 0;
      try {
        const decoder = new OfflineAudioContext(1, 1, 48000);
        // Read a few files at once so a large mapset cannot queue every decode at startup.
        await Promise.all(Array.from({ length: Math.min(files.length, 4) }, async () => {
          while (current && next < files.length) {
            const file = files[next++]!;
            try {
              const bytes = await read(file);
              if (!current) return;
              const audio = await decoder.decodeAudioData(bytes);
              if (!current) return;
              if (audio.duration > 30) {
                unread++;
                continue;
              }
              const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
              const ms = estimateOnsetMs(channels, audio.sampleRate);
              if (ms !== null && ms > DELAY_TARGET_MS) warnings.push({ file, ms });
            } catch {
              unread++;
            }
          }
        }));
      } catch {
        unread = files.length;
      }
      if (current) {
        warnings.sort((a, b) => b.ms - a.ms || a.file.localeCompare(b.file));
        completed.current = files;
        setResult({ warnings, unread });
      }
    };

    void scan();
    return () => { current = false; };
  }, [active, dir, files, readMedia]);

  return (
    <Accordion variant="separated" defaultValue="delay">
      <Accordion.Item value="delay" className="workbench-check">
        <Accordion.Control>
          <Group justify="space-between" gap="xs">
            <Text size="sm" fw={600}>Sample delay</Text>
            <Badge variant="light" color={result?.warnings.length ? "orange" : "gray"}>
              {result ? `${result.warnings.length} possible ${result.warnings.length === 1 ? "delay" : "delays"}` : "Checking…"}
            </Badge>
          </Group>
        </Accordion.Control>
        <Accordion.Panel>
          <Stack gap={6}>
            {!result ? <Text size="sm" c="dimmed" role="status">Scanning hitsound files…</Text> : (
              <>
                {result.warnings.length > 0 ? (
                  <>
                    <ScrollArea.Autosize mah={180} type="auto">
                      <Stack gap={4} pr="xs">
                        {result.warnings.map(({ file, ms }) => (
                          <Group key={file} className="delay-warning" justify="space-between" gap={4} wrap="wrap">
                            {dir ? <MapsetFileLink dir={dir} file={file} /> : <Text size="sm">{file}</Text>}
                            <Text size="sm" c="orange.3">Seems delayed by {ms.toFixed(2)} ms</Text>
                          </Group>
                        ))}
                      </Stack>
                    </ScrollArea.Autosize>
                    <Text size="xs" c="dimmed">This detection could be wrong. Please check the sample manually.</Text>
                  </>
                ) : (
                  <Text size="sm" c="dimmed">
                    {files.length === 0 ? "No WAV or OGG samples in this mapset." :
                      result.unread === files.length ? "No samples could be checked." : "No possible delays found."}
                  </Text>
                )}
                {!!result.unread && <Text size="xs" c="dimmed">{result.unread} could not be checked.</Text>}
              </>
            )}
          </Stack>
        </Accordion.Panel>
      </Accordion.Item>
    </Accordion>
  );
}
