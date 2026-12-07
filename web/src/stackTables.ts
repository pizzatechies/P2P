/**
 * Phones: tables turn into one small card per row (see `table.table[data-stack]` in styles.css), so
 * nothing runs off the screen or has to be scrolled sideways. CSS can only label a cell from its own
 * attributes, so this copies each column's heading onto its cells as `data-label`, and keeps doing so
 * as React adds and changes rows. A table opts out with `data-no-stack`.
 */
function label(table: HTMLTableElement) {
  if (table.hasAttribute("data-no-stack")) return;
  const headRow = table.tHead?.rows[0];
  if (!headRow) return;
  const names: string[] = [];
  for (const th of Array.from(headRow.cells)) {
    const text = (th.textContent ?? "").trim();
    for (let i = 0; i < Math.max(1, th.colSpan); i++) names.push(text);
  }
  for (const body of [...Array.from(table.tBodies), ...(table.tFoot ? [table.tFoot] : [])]) {
    for (const row of Array.from(body.rows)) {
      let col = 0;
      for (const cell of Array.from(row.cells)) {
        // A cell spanning columns (an empty-list message, a total) gets the whole card width, unlabelled.
        const name = cell.colSpan > 1 ? "" : (names[col] ?? "");
        if (cell.getAttribute("data-label") !== name) cell.setAttribute("data-label", name);
        col += Math.max(1, cell.colSpan);
      }
    }
  }
  if (!table.hasAttribute("data-stack")) table.setAttribute("data-stack", "");
}

export function stackTables(root: HTMLElement) {
  let queued = false;
  const run = () => {
    queued = false;
    root.querySelectorAll<HTMLTableElement>("table.table").forEach(label);
  };
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(run);
  };
  new MutationObserver(schedule).observe(root, { childList: true, subtree: true, characterData: true });
  schedule();
}
