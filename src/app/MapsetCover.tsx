import { Box, Image, Portal } from "@mantine/core";
import { useEffect, useState } from "react";
import type { Beatmap } from "../core/beatmap";
import { readMapsetMedia } from "./backend";

export function coverFile(map: Beatmap, files: string[]) {
  const background = map.background?.replaceAll("\\", "/").toLowerCase();
  const file = background && files.find((name) => name.toLowerCase() === background);
  return file && /\.(png|jpe?g|webp)$/i.test(file) ? file : undefined;
}

export function MapsetCover({ dir, name, revision = 0, pickerOpen, readMedia }: {
  dir?: string; name?: string; revision?: number; pickerOpen?: boolean;
  readMedia?: (name: string) => Promise<ArrayBuffer>;
}) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    setUrl(undefined);
    if (!name) return;
    const read = readMedia ? readMedia(name) : dir ? readMapsetMedia(dir, name) : null;
    if (!read) return;
    let current = true;
    let objectUrl: string | undefined;
    void read.then((bytes) => {
      if (!current) return;
      objectUrl = URL.createObjectURL(new Blob([bytes]));
      setUrl(objectUrl);
    }).catch(() => {});
    return () => {
      current = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [dir, name, revision, readMedia]);

  return (
    <>
      <Box className="cover-art" aria-hidden>
        {url && <Image src={url} alt="" w="100%" h="100%" fit="cover" onError={() => setUrl(undefined)} />}
      </Box>
      {pickerOpen !== undefined && (
        <Portal>
          <div className="mapset-picker-backdrop" data-open={pickerOpen || undefined} aria-hidden>
            {url && <Image src={url} alt="" w="100%" h="100%" fit="cover" />}
          </div>
        </Portal>
      )}
    </>
  );
}
