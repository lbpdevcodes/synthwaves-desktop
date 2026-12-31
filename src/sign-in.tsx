import { useState, type FormEvent } from "react";
import { UpdateOffer } from "./frame/update-offer";
import { useServer } from "./lib/context";
import { lastServer } from "./lib/last-server";
import { wordsFor } from "./lib/trouble";

const FIELD =
  "mt-1 h-9 w-full touch:h-11 rounded-lg border border-line-strong bg-canvas px-3 text-ink select-text hover:border-muted";

export function SignIn({ note, onDone }: { note?: string; onDone(server: string): void }) {
  const server = useServer();
  const [trouble, setTrouble] = useState(note);
  const [busy, setBusy] = useState(false);
  const [last] = useState(lastServer);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setTrouble(undefined);
    try {
      const said = (name: string) => String(form.get(name));
      onDone(await server.signIn(said("server"), said("email"), said("password")));
    } catch (error) {
      setTrouble(wordsFor(error));
      setBusy(false);
    }
  };

  return (
    <main className="grid h-full place-items-center bg-(image:--backdrop-hero)">
      <form onSubmit={submit} className="w-80 rounded-2xl bg-surface p-6 shadow-2xl">
        <h1 className="font-display text-3xl font-semibold">Sign in to synthwaves</h1>
        <label className="mt-5 block text-muted">
          Server
          <input
            name="server"
            inputMode="url"
            required
            autoFocus={!last}
            defaultValue={last}
            placeholder="music.example.com"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className={FIELD}
          />
        </label>
        <label className="mt-3 block text-muted">
          Email address
          <input name="email" type="email" required autoFocus={!!last} autoComplete="username" className={FIELD} />
        </label>
        <label className="mt-3 block text-muted">
          Password
          <input name="password" type="password" required autoComplete="current-password" className={FIELD} />
        </label>
        {trouble && (
          <p role="alert" className="mt-3 text-danger">
            {trouble}
          </p>
        )}
        <button
          disabled={busy}
          className="mt-5 h-9 w-full touch:h-11 rounded-lg bg-primary font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-60"
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>
        <div className="mt-3 empty:hidden">
          <UpdateOffer />
        </div>
      </form>
    </main>
  );
}
