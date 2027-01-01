// The quiet icon group at the right end of each panel's tab row.
//
// The row itself is React's, and it re-renders on every panel change, so
// anything appended into it is wiped. The group therefore lives in our own
// per-document container (div.ove-doc, outside the editor's subtree) and is
// parked over the row's right end, re-measured when the panel resizes.
//
// Only the buttons that map onto something the editor really does are here:
// "AA" toggles the translation annotations, and the maximize button flips the
// panel's own fullScreen flag. The mockup's gear has no counterpart -- the
// editor exposes no settings command to this side of the API -- so it is left
// out rather than wired to a surprise.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ovePanelIcons = api;
})(typeof self !== "undefined" ? self : this, function () {
  const activeEditor = () => {
    const doc = window.oveTabs && window.oveTabs.getActive();
    return (doc && doc.editor) || null;
  };

  const container = () => document.querySelector(".ove-doc-active");

  function state(ed) {
    try {
      return ed.getState();
    } catch (e) {
      return null;
    }
  }

  // Which panel the row belongs to: its front tab carries the panel id that
  // panelsShown uses.
  function panelIdOf(row) {
    const tab = row.querySelector(".veTabActive");
    const handle = tab && tab.closest("[data-rfd-draggable-id]");
    return (handle && handle.dataset.rfdDraggableId) || null;
  }

  function toggleTranslations() {
    const ed = activeEditor();
    const st = ed && state(ed);
    if (!st) return;
    const on = !(st.annotationVisibility || {}).translations;
    ed.updateEditor({ annotationVisibility: { translations: on } });
    refresh();
  }

  // Matches the editor's own reducer: one panel per group can be full screen.
  function toggleFullScreen(panelId) {
    const ed = activeEditor();
    const st = ed && state(ed);
    if (!st) return;
    const panelsShown = (st.panelsShown || []).map((group) =>
      group.map((p) => Object.assign({}, p, { fullScreen: p.id === panelId ? !p.fullScreen : false }))
    );
    ed.updateEditor({ panelsShown });
    refresh();
  }

  function makeGroup() {
    const g = document.createElement("div");
    g.className = "ove-panel-icons";

    const aa = document.createElement("button");
    aa.className = "ove-panel-icon ove-panel-icon-aa";
    aa.textContent = "AA";
    aa.title = "Show amino acid translations";
    aa.addEventListener("click", toggleTranslations);

    const full = document.createElement("button");
    full.className = "ove-panel-icon ove-panel-icon-full";
    full.appendChild(document.createElement("span")).className =
      "bp3-icon-standard bp3-icon-maximize";
    full.title = "Maximize this panel";
    full.addEventListener("click", () => toggleFullScreen(g.dataset.panel));

    g.appendChild(aa);
    g.appendChild(full);
    return g;
  }

  let scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      refresh();
    });
  }

  let observer = null;
  let resizer = null;
  let observed = [];

  function build() {
    if (observer) return;
    // React replaces the rows wholesale, so new ones have to be found; and the
    // panels settle to their new width a tick after that, so the rows are also
    // watched for resize. Both defer to one frame, so the editor's render
    // storms cost a single pass.
    observer = new MutationObserver(schedule);
    observer.observe(document.getElementById("ove-docs") || document.body, {
      childList: true,
      subtree: true,
    });
    resizer = new ResizeObserver(schedule);
    window.addEventListener("resize", schedule);
    refresh();
  }

  // Re-pointed only when the rows themselves changed: observing fires the
  // callback once per element, which would otherwise loop through refresh.
  function watch(rows) {
    if (rows.length === observed.length && rows.every((r, i) => r === observed[i])) return;
    observed = rows;
    resizer.disconnect();
    rows.forEach((r) => resizer.observe(r));
  }

  function refresh() {
    const host = container();
    if (!host) return;
    const rows = [...host.querySelectorAll(".ve-draggable-tabs")];
    if (resizer) watch(rows);
    const groups = [...host.querySelectorAll(":scope > .ove-panel-icons")];
    // a closed document takes its container, and with it its groups, away
    while (groups.length > rows.length) groups.pop().remove();
    while (groups.length < rows.length) groups.push(host.appendChild(makeGroup()));

    const ed = activeEditor();
    const st = ed && state(ed);
    const on = !!(st && (st.annotationVisibility || {}).translations);
    const hostRect = host.getBoundingClientRect();

    rows.forEach((row, i) => {
      const g = groups[i];
      const panelId = panelIdOf(row);
      g.dataset.panel = panelId || "";
      const r = row.getBoundingClientRect();
      g.style.top = `${r.top - hostRect.top}px`;
      g.style.height = `${r.height}px`;
      g.style.left = `${r.right - hostRect.left}px`; // right edge; CSS pulls it back
      const panel = (st ? st.panelsShown || [] : []).flat().find((p) => p && p.id === panelId);
      g.querySelector(".ove-panel-icon-aa").classList.toggle("ove-panel-icon-active", on);
      const full = g.querySelector(".ove-panel-icon-full");
      full.classList.toggle("ove-panel-icon-active", !!(panel && panel.fullScreen));
      full.title = panel && panel.fullScreen ? "Restore this panel" : "Maximize this panel";
      g.querySelectorAll(".ove-panel-icon").forEach((b) => {
        b.disabled = !ed;
      });
    });
  }

  return { build, refresh, panelIdOf };
});
