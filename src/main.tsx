import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app";
import { ServerProvider } from "./lib/context";
import type { Server } from "./lib/server";
import "./styles.css";

// `VITE_SCENES=1 npm run tauri dev` runs the real window on the pretend server.
const server = async (): Promise<Server> =>
  import.meta.env.DEV && import.meta.env.VITE_SCENES
    ? (await import("../scenes/fake")).fakeServer()
    : (await import("./lib/tauri")).tauri;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ServerProvider value={await server()}>
      <App />
    </ServerProvider>
  </StrictMode>,
);
