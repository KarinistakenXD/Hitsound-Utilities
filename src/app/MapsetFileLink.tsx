import { Anchor, Text } from "@mantine/core";
import { useState } from "react";
import { revealMapsetFile } from "./backend";

export function MapsetFileLink({ dir, file }: { dir: string; file: string }) {
  const [error, setError] = useState("");

  return <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
    <Anchor component="button" type="button" size="sm" title="Show in folder" onClick={async () => {
      setError("");
      try {
        await revealMapsetFile(dir, file.replace(/^(?:\.[\\/])+/, ""));
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    }}>{file}</Anchor>
    {error && <Text size="xs" c="dimmed" role="status">{error}</Text>}
  </div>;
}
