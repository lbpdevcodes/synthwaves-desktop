import { useEffect, useRef, useState, type ReactNode } from "react";
import { Dialog } from "../components/dialog";
import { wordsFor } from "../lib/trouble";

// A dialog that first has to read what it is about. It opens at once, and can be left meanwhile.
export function Reading<T>({
  title,
  action,
  ask,
  onLeave,
  children,
}: {
  title: string;
  action: string;
  ask(): Promise<T>;
  onLeave(): void;
  children(read: T): ReactNode;
}) {
  const [read, setRead] = useState<{ it: T } | null>(null);
  const [trouble, setTrouble] = useState<unknown>(null);
  const first = useRef(ask);
  useEffect(() => {
    let here = true;
    first.current().then(
      (it) => here && setRead({ it }),
      (error: unknown) => here && setTrouble(error),
    );
    return () => void (here = false);
  }, []);
  if (read) return children(read.it);
  return (
    <Dialog
      key="reading"
      title={title}
      action={action}
      careful
      ready={false}
      onDone={async () => null}
      onLeave={onLeave}
    >
      {trouble === null ? (
        <p className="text-muted">Loading…</p>
      ) : (
        <p role="alert" className="text-danger">
          {wordsFor(trouble)}
        </p>
      )}
    </Dialog>
  );
}
