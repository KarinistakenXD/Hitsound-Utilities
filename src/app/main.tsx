import "@mantine/core/styles.css";
import { MantineProvider } from "@mantine/core";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { IslandProvider } from "./island-state";
import { LanguageProvider } from "./language";
import { theme } from "./theme";

createRoot(document.getElementById("root")!).render(
  <MantineProvider theme={theme} forceColorScheme="dark">
    <LanguageProvider>
      <IslandProvider>
        <App />
      </IslandProvider>
    </LanguageProvider>
  </MantineProvider>,
);
