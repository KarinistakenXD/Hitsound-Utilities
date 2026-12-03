import { Box, Image, Portal } from "@mantine/core";
import { useEffect, useState } from "react";
import type { Beatmap } from "../core/beatmap";
import { readMapsetMedia } from "./backend";

export function coverFile(map: Beatmap, files: string[]) {
  const background = map.background?.toLowerCase();
  const file = background && files.find((name) => name.toLowerCase() === background);
  return file && /\.(png|jpe?g|webp)$/i.test(file) ? file : undefined;
}

export function MapsetCover({ dir, name, revision = 0, pickerOpen }: {
  dir: string; name?: string; revision?: number; pickerOpen?: boolean;
}) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    setUrl(undefined);
    if (!name) return;
    let current = true;
    let objectUrl: string | undefined;
    void readMapsetMedia(dir, name).then((bytes) => {
      if (!current) return;
      objectUrl = URL.createObjectURL(new Blob([bytes]));
      setUrl(objectUrl);
    }).catch(() => {});
    return () => {
      current = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [dir, name, revision]);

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
