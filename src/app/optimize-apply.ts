import { pcmToWave16 } from "../core/sample-pcm";
import { renameSampleReferences } from "../core/sample-rename";
import type { SampleInfo } from "../core/sample-size";
import {
  deleteUnusedSample, type DifficultyWrite, encodeVorbis, readMapsetMedia, removeReplacedSample, writeConvertedSample,
  writeDifficulties, writeTrimmedSample,
} from "./backend";
import { pcmFromBytes, type Target } from "./encode-estimates";

export interface SampleChange {
  info: SampleInfo;
  target: Target;
}

export interface ApplyResult {
  /** Samples now in their new form. */
  changed: number;
  /** Re-encodes that came out no smaller, so the original was kept. */
  kept: number;
  failed: { file: string; message: string }[];
  /** Difficulty and storyboard files whose sample names were updated. */
  renamed: number;
  /** Unused samples deleted. */
  deleted: number;
}

type Text = { name: string; text: string };

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Sample names that would change in each text, for the confirmation summary. */
export function referenceChanges(changes: SampleChange[], texts: Text[]): DifficultyWrite[] {
  const renames = new Map(changes.filter(({ info, target }) => target.output !== info.file)
    .map(({ info, target }) => [info.file.toLowerCase(), target.output] as const));
  if (!renames.size) return [];
  return texts.flatMap(({ name, text }) => {
    const next = renameSampleReferences(text, renames);
    return next === text ? [] : [{ name, expected: text, text: next }];
  });
}

/**
 * Writes each planned sample, then points the difficulties and storyboards at converted ones,
 * then removes the files they replaced. A failure stops the later steps for that sample, so a
 * file is only removed once nothing names it any more. Nothing is backed up.
 */
export async function applySampleChanges(dir: string, changes: SampleChange[], texts: Text[],
  onProgress: (done: number, total: number) => void, deletions: string[] = []): Promise<ApplyResult> {
  const result: ApplyResult = { changed: 0, kept: 0, failed: [], renamed: 0, deleted: 0 };
  const converted: { change: SampleChange; original: ArrayBuffer }[] = [];
  const conversions = changes.filter(({ info, target }) => target.output !== info.file).length;
  const total = deletions.length + changes.length + (conversions ? 1 + conversions : 0);
  let done = 0;
  const step = () => onProgress(++done, total);

  // Unused samples go first; the app already checked that nothing names them.
  for (const file of deletions) {
    try {
      await deleteUnusedSample(dir, file, await readMapsetMedia(dir, file));
      result.deleted++;
    } catch (error) {
      result.failed.push({ file, message: message(error) });
    }
    step();
  }

  for (const change of changes) {
    const { info, target } = change;
    try {
      const original = await readMapsetMedia(dir, info.file);
      const pcm = await pcmFromBytes(info, original);
      const bytes = target.to === "wav" ? pcmToWave16(pcm) : new Uint8Array(await encodeVorbis(pcm, target.kbps));
      if (target.output === info.file) {
        // A lower bitrate that wouldn't save anything leaves the file as it is.
        if (bytes.byteLength >= original.byteLength) result.kept++;
        else {
          await writeTrimmedSample(dir, info.file, original, bytes);
          result.changed++;
        }
      } else {
        await writeConvertedSample(dir, info.file, target.output, original, bytes);
        converted.push({ change, original });
      }
    } catch (error) {
      result.failed.push({ file: info.file, message: message(error) });
    }
    step();
  }

  if (!converted.length) return result;
  try {
    const writes = referenceChanges(converted.map(({ change }) => change), texts);
    if (writes.length) await writeDifficulties(dir, writes);
    result.renamed = writes.length;
  } catch (error) {
    // The new files stay beside the originals, which the difficulties still use.
    for (const { change } of converted) {
      result.failed.push({ file: change.info.file, message: `${change.target.output} was written, but the difficulties still use the original. ${message(error)}` });
    }
    return result;
  }
  step();

  for (const { change, original } of converted) {
    try {
      await removeReplacedSample(dir, change.info.file, change.target.output, original);
      result.changed++;
    } catch (error) {
      result.failed.push({ file: change.info.file, message: message(error) });
    }
    step();
  }
  return result;
}
