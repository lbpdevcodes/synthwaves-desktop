import { useCallback, useEffect, useState } from "react";
import { useServer } from "./lib/context";
import { keepServer, moveTo } from "./lib/last-server";
import { wordsFor } from "./lib/trouble";
import { SignIn } from "./sign-in";
import { SignedIn } from "./signed-in";

type Where = { is: "opening" } | { is: "out"; note?: string } | { is: "in" };

export function App() {
  const server = useServer();
  const [where, setWhere] = useState<Where>({ is: "opening" });

  const leave = useCallback((note?: string) => setWhere({ is: "out", note }), []);

  const enter = (home: string) => {
    moveTo(home);
    setWhere({ is: "in" });
  };

  useEffect(() => {
    server.signedIn().then(
      (home) => {
        if (home !== null) keepServer(home);
        setWhere({ is: home === null ? "out" : "in" });
      },
      (error) => setWhere({ is: "out", note: wordsFor(error) }),
    );
  }, [server]);

  if (where.is === "opening") return null;
  if (where.is === "out") return <SignIn note={where.note} onDone={enter} />;
  return <SignedIn onSignedOut={leave} />;
}
