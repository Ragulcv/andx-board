/**
 * Board skeleton.
 *
 * The board is the heaviest route in the app — six queries plus up to 500 cards —
 * so without this a project switch is a blank pane for as long as the slowest
 * query takes. The shapes mirror the real header, stat row and columns so the
 * layout does not jump when the data lands.
 */
function Bar({ className }: { className: string }) {
  return <span className={`block animate-pulse rounded bg-surface-2 ${className}`} />;
}

export default function BoardLoading() {
  return (
    <div
      className="flex w-full flex-1 flex-col gap-5 px-4 py-6 sm:px-6"
      // role="status" rather than a bare aria-label, which a plain div ignores.
      role="status"
      aria-busy="true"
      aria-label="Loading the board"
    >
      <header className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Bar className="h-3 w-3 rounded-full" />
          <Bar className="h-5 w-40" />
          <Bar className="h-4 w-14" />
        </div>

        <div className="flex flex-wrap items-center gap-x-8 gap-y-3 rounded-xl border border-border bg-surface px-4 py-3">
          {["Done", "In progress", "Completed", "Overdue"].map((label) => (
            <div key={label} className="flex flex-col gap-1.5">
              <Bar className="h-5 w-12" />
              <Bar className="h-2 w-16" />
            </div>
          ))}
        </div>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {["todo", "in-progress", "in-review", "done"].map((column) => (
          <div key={column} className="flex flex-col gap-2 rounded-xl border border-border p-2">
            <Bar className="h-3 w-20" />
            {[0, 1, 2].map((card) => (
              <div key={card} className="rounded-lg border border-border bg-surface p-3">
                <Bar className="h-2.5 w-14" />
                <Bar className="mt-2 h-3 w-full" />
                <Bar className="mt-1.5 h-3 w-2/3" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
