// The left navigation (#61).
//
// Replaces reading the panel-group tabs to find things: picking an item
// rearranges the editor's columns through its own API, so this is all our
// DOM outside the editor and needs no bundle patch or fork change.
//
// "Vector" shows the map alone, "Sequence" the sequence alone, "Split" the
// pairing that actually gets used, and Features / Primers jump the Properties
// panel to its own tab. History is a dialog rather than a panel, so that item
// opens it.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.oveSidebar = api;
})(typeof self !== "undefined" ? self : this, function () {
  const VIEWS = [
    { key: "vector", label: "Vector", icon: "circle" },
    { key: "sequence", label: "Sequence", icon: "align-left" },
    { key: "split", label: "Split", icon: "column-layout" },
    { key: "features", label: "Features", icon: "layers" },
    { key: "primers", label: "Primers", icon: "flow-review" },
    { key: "cutsites", label: "Restriction sites", icon: "cut" },
    { key: "history", label: "History", icon: "history" },
  ];

  // The toggles the View menu already carries, named as the map names them.
  const LAYERS = [
    { key: "features", label: "Features" },
    { key: "primers", label: "Primers" },
    { key: "parts", label: "Parts" },
    { key: "cutsites", label: "Restriction sites" },
    { key: "orfs", label: "ORFs" },
  ];

  // nav items that are a tab of the Properties panel rather than a panel of
  // their own. The ids are the editor's own propertiesList ids.
  const PROPERTIES_TABS = ["features", "primers", "cutsites"];

  let el = null;
  let navHost = null;
  let layerHost = null;

  const activeEditor = () => {
    const doc = window.oveTabs && window.oveTabs.getActive();
    return (doc && doc.editor) || null;
  };

  const panelsOf = (ed) => {
    try {
      return ed.getState().panelsShown || [];
    } catch (e) {
      return [];
    }
  };

  // An alignment panel's id is generated per alignment, so it cannot be named
  // here: whatever is open is read off the current layout and carried into the
  // new one. Dropping it would close someone's alignment on a nav click.
  const alignmentsIn = (panels) =>
    panels.flat().filter((p) => p && p.type === "alignment");

  const panel = (id, name, active) => ({ id, name, active: !!active });

  function columnsFor(key, panels) {
    const keep = alignmentsIn(panels);
    const map = [panel("circular", "Circular Map", true), panel("rail", "Linear Map", false)];
    // whichever map tab was in front stays in front
    const wasRail = panels
      .flat()
      .some((p) => p && p.id === "rail" && p.active);
    if (wasRail) {
      map[0].active = false;
      map[1].active = true;
    }
    if (key === "sequence") return [[panel("sequence", "Sequence Map", true), ...keep]];
    if (PROPERTIES_TABS.indexOf(key) !== -1) {
      return [[panel("properties", "Properties", true), ...keep]];
    }
    if (key === "split") {
      return [[...map, ...keep], [panel("sequence", "Sequence Map", true)]];
    }
    return [[...map, ...keep]]; // vector
  }

  // Which item the current layout corresponds to, so the nav reflects what is
  // on screen rather than only what was last clicked here — the Cloning tools
  // and the alignment view rearrange the panels too.
  function currentKey(ed) {
    const panels = panelsOf(ed);
    const cols = panels.filter((c) => c && c.length);
    const ids = cols.map((c) => c.filter((p) => p && p.type !== "alignment").map((p) => p.id));
    const has = (col, id) => col && col.indexOf(id) !== -1;
    if (ids.length > 1 && has(ids[0], "circular") && has(ids[1], "sequence")) return "split";
    if (ids.length === 1 && has(ids[0], "properties")) {
      let tab = "features";
      try {
        tab = (ed.getState().propertiesTool || {}).tabId || "features";
      } catch (e) {
        /* fall back to features */
      }
      // the panel's other tabs (general, genbank, ...) are reachable inside
      // the panel and have no nav item, so nothing is highlighted for them
      return PROPERTIES_TABS.indexOf(tab) !== -1 ? tab : null;
    }
    if (ids.length === 1 && has(ids[0], "sequence")) return "sequence";
    if (ids.length === 1 && has(ids[0], "circular")) return "vector";
    return null;
  }

  function pick(key) {
    if (key === "history") {
      if (window.oveHistory && window.oveHistory.open) window.oveHistory.open();
      return;
    }
    const ed = activeEditor();
    if (!ed) return;
    const next = { panelsShown: columnsFor(key, panelsOf(ed)) };
    if (PROPERTIES_TABS.indexOf(key) !== -1) next.propertiesTool = { tabId: key };
    ed.updateEditor(next);
    refresh();
  }

  function toggleLayer(name, on) {
    const ed = activeEditor();
    if (!ed) return;
    ed.updateEditor({ annotationVisibility: { [name]: on } });
    refresh();
  }

  function build() {
    if (el) return;
    el = document.createElement("div");
    el.id = "ove-sidebar";

    navHost = document.createElement("nav");
    navHost.className = "ove-nav";
    el.appendChild(navHost);

    const head = document.createElement("div");
    head.className = "ove-nav-head";
    head.textContent = "Layers";
    el.appendChild(head);

    layerHost = document.createElement("div");
    layerHost.className = "ove-nav-layers";
    el.appendChild(layerHost);

    VIEWS.forEach((v) => {
      const b = document.createElement("button");
      b.className = "ove-nav-item";
      b.dataset.key = v.key;
      const i = document.createElement("span");
      i.className = `bp3-icon-standard bp3-icon-${v.icon}`;
      const t = document.createElement("span");
      t.textContent = v.label;
      b.appendChild(i);
      b.appendChild(t);
      b.addEventListener("click", () => pick(v.key));
      navHost.appendChild(b);
    });

    LAYERS.forEach((l) => {
      const row = document.createElement("label");
      row.className = "bp3-control bp3-checkbox ove-nav-layer";
      const box = document.createElement("input");
      box.type = "checkbox";
      box.addEventListener("change", () => toggleLayer(l.key, box.checked));
      const mark = document.createElement("span");
      mark.className = "bp3-control-indicator";
      row.appendChild(box);
      row.appendChild(mark);
      row.appendChild(document.createTextNode(l.label));
      row.dataset.key = l.key;
      layerHost.appendChild(row);
    });

    document.body.appendChild(el);
    document.body.classList.add("ove-has-sidebar");
  }

  // The nav sits between the editor's toolbar and its status bar, both of
  // which run the full width. Their heights are measured rather than assumed:
  // the toolbar wraps to a second row at narrow widths, and a nav pinned to a
  // guessed height would then overlap it.
  let watching = null;
  function measureChrome() {
    const bar = document.querySelector(".veToolbar-outer");
    const status = document.querySelector(".veStatusBar");
    const set = (name, px) => {
      if (px > 0) document.body.style.setProperty(name, `${Math.round(px)}px`);
    };
    if (bar) set("--ove-toolbar-h", bar.getBoundingClientRect().height);
    if (status) set("--ove-statusbar-h", status.getBoundingClientRect().height);
    if (bar && typeof ResizeObserver === "function" && watching !== bar) {
      if (watching && watching.__oveRo) watching.__oveRo.disconnect();
      const ro = new ResizeObserver(() => measureChrome());
      ro.observe(bar);
      bar.__oveRo = ro;
      watching = bar;
    }
  }

  function refresh() {
    measureChrome();
    if (!el) return;
    const ed = activeEditor();
    const key = ed ? currentKey(ed) : null;
    navHost.querySelectorAll(".ove-nav-item").forEach((b) => {
      b.classList.toggle("ove-nav-active", b.dataset.key === key);
      // with no editor there is nothing to rearrange
      b.disabled = !ed && b.dataset.key !== "history";
    });
    let vis = {};
    try {
      vis = (ed && ed.getState().annotationVisibility) || {};
    } catch (e) {
      /* leave the boxes alone */
    }
    layerHost.querySelectorAll(".ove-nav-layer").forEach((row) => {
      const box = row.querySelector("input");
      if (box) box.checked = !!vis[row.dataset.key];
      box.disabled = !ed;
    });
  }

  // columnsFor and currentKey are pulled out so the layout each nav item
  // produces can be checked without a running editor.
  return { build, refresh, columnsFor, currentKey, VIEWS, PROPERTIES_TABS };
});
