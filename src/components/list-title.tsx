import type { ReactNode } from "react";
import { VIEWS, type View } from "../lists/view";
import { GridIcon, ListIcon } from "./icons";
import { PageTitle } from "./page";

const SHOWN = { grid: { name: "Grid", Icon: GridIcon }, list: { name: "List", Icon: ListIcon } };

function ViewSwitch({ view, onView }: { view: View; onView(view: View): void }) {
  return (
    <div role="radiogroup" aria-label="View" className="flex gap-1">
      {VIEWS.map((one) => {
        const { name, Icon } = SHOWN[one];
        return (
          <label key={one} className="season" title={name}>
            <input
              type="radio"
              name="view"
              aria-label={name}
              className="sr-only"
              checked={one === view}
              onChange={() => onView(one)}
            />
            <Icon />
          </label>
        );
      })}
    </div>
  );
}

// The top of a page that is covers or rows, with the switch between them.
export function ListTitle({
  title,
  view,
  onView,
  beside,
}: {
  title: string;
  view: View;
  onView(view: View): void;
  beside?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-3">
      <PageTitle>{title}</PageTitle>
      <div className="flex items-center gap-2">
        {beside}
        <ViewSwitch view={view} onView={onView} />
      </div>
    </div>
  );
}
