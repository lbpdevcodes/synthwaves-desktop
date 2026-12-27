import { useEffect, useState } from "react";
import { useServer } from "../lib/context";
import { wordsFor } from "../lib/trouble";

// Looks for a newer version when the app opens, signed in or not. It is fetched before it is offered, and
// nothing restarts until somebody asks. A look that fails says nothing: the next opening looks again.
export function UpdateOffer() {
  const { update, restartToUpdate } = useServer();
  const [version, setVersion] = useState<string | null>(null);
  const [restarting, setRestarting] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);

  useEffect(() => {
    update().then(setVersion, () => undefined);
  }, [update]);
  if (!version) return null;

  const restart = async () => {
    setRestarting(true);
    setTrouble(null);
    try {
      await restartToUpdate();
    } catch (error) {
      setTrouble(wordsFor(error));
      setRestarting(false);
    }
  };
  return (
    <>
      {trouble && (
        <p role="alert" className="px-2 pb-1 text-xs text-danger">
          {trouble}
        </p>
      )}
      <button type="button" onClick={() => void restart()} disabled={restarting} className="sidebar-entry w-full">
        <span className="min-w-0 flex-1 truncate text-left text-ink">
          {restarting ? "Updating…" : "Restart to update"}
        </span>
        <span className="text-xs">{version}</span>
      </button>
    </>
  );
}
