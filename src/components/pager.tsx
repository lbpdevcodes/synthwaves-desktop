import { pagesShown } from "../lists/videos";
import { IconButton } from "./buttons";
import { BackIcon, ForwardIcon } from "./icons";

export interface Paged {
  page: number;
  pages: number;
  from: number;
  to: number;
  total: number;
}

// The pages of a long list, at its foot. A list with one page needs none.
export function Pager({ page, pages, from, to, total, onTurn }: Paged & { onTurn(page: number): void }) {
  if (pages < 2) return null;
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center gap-1 pb-7">
      <p className="mr-auto text-muted tabular-nums">
        {from}–{to} of {total}
      </p>
      <IconButton label="Previous page" disabled={page === 1} onClick={() => onTurn(page - 1)}>
        <BackIcon />
      </IconButton>
      {pagesShown(page, pages).map((one, index) =>
        one === null ? (
          <span key={`gap ${index}`} className="px-1 text-muted">
            …
          </span>
        ) : (
          <button
            key={one}
            type="button"
            aria-label={`Page ${one}`}
            aria-current={one === page ? "page" : undefined}
            onClick={() => onTurn(one)}
            className={`h-8 min-w-8 rounded-md px-2 tabular-nums ${
              one === page ? "bg-raised font-semibold text-ink" : "text-muted hover:text-ink"
            }`}
          >
            {one}
          </button>
        ),
      )}
      <IconButton label="Next page" tip="left" disabled={page === pages} onClick={() => onTurn(page + 1)}>
        <ForwardIcon />
      </IconButton>
    </nav>
  );
}
