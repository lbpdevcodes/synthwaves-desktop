import { createContext, useContext } from "react";
import type { Server } from "./server";

const ServerContext = createContext<Server | null>(null);

export const ServerProvider = ServerContext.Provider;

export function useServer(): Server {
  const server = useContext(ServerContext);
  if (!server) throw new Error("useServer needs a ServerProvider");
  return server;
}
