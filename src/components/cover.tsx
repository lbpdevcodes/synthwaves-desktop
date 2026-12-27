import { useServer } from "../lib/context";

// A picture, or a quiet ground where there is none. The size comes from the class.
export function Cover({ id, className = "" }: { id: number | null; className?: string }) {
  const server = useServer();
  return (
    <span className={`block shrink-0 overflow-hidden bg-raised ${className}`}>
      {id !== null && (
        <img
          src={server.cover(id)}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          className="size-full object-cover"
        />
      )}
    </span>
  );
}

// A list's covers: four in a square, or the first alone when there are fewer.
export function Mosaic({ ids, className = "" }: { ids: number[]; className?: string }) {
  if (ids.length < 4) return <Cover id={ids[0] ?? null} className={className} />;
  return (
    <span className={`grid shrink-0 grid-cols-2 grid-rows-2 overflow-hidden bg-raised ${className}`}>
      {ids.slice(0, 4).map((id) => (
        <Cover key={id} id={id} />
      ))}
    </span>
  );
}
