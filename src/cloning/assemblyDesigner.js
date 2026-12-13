// The assembly designer: one tab per piece, a map of where that piece comes
// from, and a Product tab that puts them together.
//
// It replaces the single-form Gibson dialog. The form made you describe the
// assembly in the abstract -- pick a vector, name some inserts, hope the
// linearisation was what you meant. Here each piece gets a tab showing the
// sequence it is cut from, with the region that is carried forward highlighted
// on the map, so the thing you are about to order is the thing you can see.
//
// The sequence arithmetic lives in src/cloning/assemblyPieces.js; this file is
// the dialog. Primers are designed on the Product tab, for the whole assembly
// at once, because a Gibson primer carries a tail from its neighbour and
// cannot be designed one fragment at a time.
(function () {
  const U = () => window.oveCloningUI;
  const D = () => window.dnaTools;
  const PV = () => window.oveProductPreview;
  const AP = () => window.oveAssemblyPieces;

  const deps = () => ({
    D: D(),
    PV: PV(),
    findSites: (template, circular, oligo) =>
      window.oveCloning.findBindingSites(template, circular, oligo, 1),
  });

  let state = null;

  const sourceDocs = () => (state && state.sources) || [];

  const seqOfDoc = (doc) => doc && doc.seqJson;

  // snapshot of the editor window's tabs, to send to the designer window
  function tabsAsSources() {
    return (window.oveTabs.docs || [])
      .map((d) => ({
        id: d.id,
        name: d.name,
        seqJson: d.editor ? d.editor.getState().sequenceData : d.seqJson,
      }))
      .filter((d) => d.seqJson && d.seqJson.sequence && d.seqJson.sequence.length);
  }

  let addedCount = 0;
  function addSource(seqJson) {
    const doc = { id: `added${++addedCount}`, name: seqJson.name || `sequence ${addedCount}`, seqJson };
    state.sources = state.sources.concat([doc]);
    return doc;
  }

  function newSpec(doc, name) {
    return {
      docId: doc.id,
      source: seqOfDoc(doc),
      name,
      method: "whole",
      enzymes: [],
      region: null,
      forward: { name: "", sequence: "" },
      reverse: { name: "", sequence: "" },
      choice: 0,
      flip: false,
    };
  }

  // ------------------------------------------------------------- the dialog
  // From the editor window: hand the designer window the sequences and let the
  // main process raise it. Nothing is rendered here.
  function open({ template } = {}) {
    const sources = tabsAsSources();
    if (!sources.length) return U().toast("Open a sequence first", "warning");
    const active = window.oveTabs.getActive();
    window.api.send("ove_openAssemblyWindow", {
      sources,
      startId: (template && template.id) || (active && active.id) || sources[0].id,
    });
  }

  // In the designer's own window: take over the page.
  async function boot() {
    const payload = (await window.api.send("ove_assemblyReady")) || { sources: [] };
    window.api.on("ove_assemblySources", (p) => {
      // the editor window reopened us: refresh what we can build from, but
      // never throw away an assembly in progress
      if (!state) return;
      state.sources = mergeSources(state.sources, p.sources);
      state.render && state.render();
    });
    start(payload);
  }

  function mergeSources(existing, incoming) {
    const byId = new Map((existing || []).map((d) => [d.id, d]));
    (incoming || []).forEach((d) => byId.set(d.id, d));
    return [...byId.values()];
  }

  function start(payload) {
    const sources = payload.sources || [];
    if (!sources.length) {
      document.body.appendChild(
        U().h("div", { className: "ove-ad-empty" }, "Open a sequence in the editor first, then reopen this window.")
      );
      return;
    }
    const startDoc = sources.find((d) => d.id === payload.startId) || sources[0];
    state = {
      sources,
      tabs: [{ kind: "vector", spec: newSpec(startDoc, "vector") }],
      active: 0,
      overlap: 25,
      targetTm: 60,
      productName: `${(seqOfDoc(startDoc).name || "assembly").replace(/\.\w+$/, "")}_assembly`,
      probe: null,
      mapKind: null,
    };

    const strip = U().h("div", { className: "ove-ad-tabs" });
    const mapHost = U().h("div", { className: "ove-ad-map" });
    const panel = U().h("div", { className: "ove-ad-panel" });
    const body = U().h(
      "div",
      { className: "ove-ad-body ove-ad-window" },
      strip,
      U().h("div", { className: "ove-ad-split" }, mapHost, panel)
    );
    document.body.appendChild(body);
    state.render = () => render(strip, mapHost, panel);
    state.render();
    // the map measures its container on mount, which happens before the
    // window has been laid out; nudge it once the size is real
    setTimeout(() => window.dispatchEvent(new Event("resize")), 60);
  }

  // ------------------------------------------------------------- rendering
  // One editor owns the map pane at a time. The source tabs and the Product
  // tab show different sequences, so switching between them tears the old one
  // down -- otherwise the pane keeps whichever editor built its DOM last.
  function mapEditor(kind, mapHost) {
    if (state.mapKind === kind && state.probe) return state.probe;
    try {
      state.probe && state.probe.close();
    } catch (e) {
      /* already gone */
    }
    mapHost.innerHTML = "";
    const square = U().h("div", { className: "ove-ad-square" });
    mapHost.appendChild(square);
    state.mapKind = kind;
    state.probe = window.createVectorEditor(square, {
      editorName: kind === "product" ? "OveAssemblyProduct" : "OveAssemblyDesigner",
      readOnly: true,
      showMenuBar: false,
    });
    return state.probe;
  }

  function render(strip, mapHost, panel) {
    renderStrip(strip);
    panel.innerHTML = "";
    panel.classList.toggle("ove-ad-panel-wide", state.active === "product");
    if (state.active === "product") {
      renderProduct(mapHost, panel);
      return;
    }
    renderSource(mapHost, panel);
  }

  function renderStrip(strip) {
    strip.innerHTML = "";
    const tab = (label, key, active, sub) =>
      U().h(
        "div",
        {
          className: `ove-ad-tab${active ? " ove-ad-tab-active" : ""}`,
          onclick: () => {
            state.active = key;
            state.render();
          },
          title: sub || "",
        },
        label
      );
    state.tabs.forEach((t, i) =>
      strip.appendChild(
        tab(
          i === 0 ? "Vector" : `Fragment ${i}`,
          i,
          state.active === i,
          AP().describe(t.spec, deps())
        )
      )
    );
    strip.appendChild(
      U().h(
        "div",
        {
          className: "ove-ad-tab ove-ad-tab-add",
          title: "Add another fragment",
          onclick: () => {
            const docs = sourceDocs();
            state.tabs.push({ kind: "fragment", spec: newSpec(docs[0], `fragment ${state.tabs.length}`) });
            state.active = state.tabs.length - 1;
            state.render();
          },
        },
        "+"
      )
    );
    strip.appendChild(tab("Product", "product", state.active === "product"));
  }

  // --------------------------------------------------------- a source tab
  function renderSource(mapHost, panel) {
    const t = state.tabs[state.active];
    const spec = t.spec;
    const h = U().h;

    const probe = mapEditor("source", mapHost);

    const paint = () => {
      const pick = AP().chosen(spec, deps());
      const colour = PIECE_COLORS[state.active % PIECE_COLORS.length];
      probe.updateEditor({
        sequenceData: {
          ...spec.source,
          lineageAnnotations: pick
            ? [
                {
                  id: "ove-ad-chosen",
                  name: state.active === 0 ? "kept" : "insert",
                  type: "misc_feature",
                  start: pick.range.start,
                  end: pick.range.end,
                  forward: !spec.flip,
                  strand: spec.flip ? -1 : 1,
                  color: colour,
                  notes: {},
                },
              ]
            : [],
        },
        panelsShown: [
          [
            { id: "circular", name: "Map", active: true },
            { id: "rail", name: "Linear" },
            { id: "sequence", name: "Sequence" },
          ],
        ],
        selectionLayer: pick ? { start: pick.range.start, end: pick.range.end } : { start: -1, end: -1 },
      });
    };

    const redraw = () => {
      state.render();
    };

    // --- which sequence
    const docs = sourceDocs();
    const useDoc = (doc) => {
      if (!doc) return redraw();
      spec.docId = doc.id;
      spec.source = seqOfDoc(doc);
      spec.choice = 0;
      spec.enzymes = [];
      spec.region = null;
      spec.regionText = null;
      redraw();
    };
    const picker = U().select(
      docs
        .map((d) => ({ value: d.id, label: d.name }))
        .concat([
          { value: "__open", label: "Open a file\u2026" },
          { value: "__paste", label: "Paste a sequence\u2026" },
        ]),
      spec.docId,
      { width: 330 }
    );
    picker.select.addEventListener("change", async () => {
      const value = picker.select.value;
      if (value === "__open") {
        const seqs = await window.api.send("ove_pickSequenceFiles", { multi: true });
        picker.select.value = spec.docId;
        if (!seqs || !seqs.length) return redraw();
        useDoc(seqs.map(addSource)[0]);
        return;
      }
      if (value === "__paste") {
        picker.select.value = spec.docId; // until the paste lands
        window.oveImport.open({
          addSequence: (seqJson) => addSource(seqJson),
          onAdded: (doc) => useDoc(doc),
        });
        return;
      }
      useDoc(docs.find((d) => d.id === value));
    });
    panel.appendChild(U().field(state.active === 0 ? "Vector" : "Fragment", picker.el));

    // --- how to get the piece out of it
    const methods = [
      ["whole", state.active === 0 ? "Use directly as the linearized vector" : "Use the whole sequence"],
      ["enzymes", "Cut with restriction enzymes"],
      ["region", "Amplify a region by PCR"],
      ["primers", "Amplify with primers I already have"],
    ];
    const methodBox = h("div", { className: "ove-ad-methods" });
    methods.forEach(([value, text]) => {
      const input = h("input", { type: "radio", name: "ove-ad-method", value, checked: spec.method === value });
      input.addEventListener("change", () => {
        spec.method = value;
        spec.choice = 0;
        redraw();
      });
      methodBox.appendChild(h("label", { className: "ove-ad-radio" }, input, h("span", {}, text)));
    });
    panel.appendChild(methodBox);

    if (spec.method === "enzymes") panel.appendChild(enzymeControls(spec, redraw));
    if (spec.method === "region") panel.appendChild(regionControls(spec, redraw));
    if (spec.method === "primers") panel.appendChild(primerControls(spec, redraw));

    // --- which of the pieces it offers
    const list = AP().candidates(spec, deps());
    panel.appendChild(h("div", { className: "ove-ad-label" }, state.active === 0 ? "Region to keep" : "Piece to insert"));
    const listBox = h("div", { className: "ove-ad-list" });
    if (!list.length) {
      listBox.appendChild(h("div", { className: "ove-cl-hint" }, emptyMessage(spec)));
    } else {
      list.forEach((c, i) => {
        listBox.appendChild(
          h(
            "div",
            {
              className: `ove-ad-row${i === (AP().chosen(spec, deps()) || {}).index ? " ove-ad-row-on" : ""}`,
              onclick: () => {
                spec.choice = i;
                redraw();
              },
            },
            h("span", {}, c.label),
            h("span", { className: "ove-ad-size" }, `${c.length} bp${c.mismatches ? ` · ${c.mismatches} mm` : ""}`)
          )
        );
      });
    }
    panel.appendChild(listBox);

    // --- orientation
    const flipRow = U().row(
      h("span", { className: "ove-ad-label" }, "Orientation"),
      U().button("→", () => {
        spec.flip = false;
        redraw();
      }, { intent: spec.flip ? undefined : "primary", title: "as it reads in the source" }),
      U().button("←", () => {
        spec.flip = true;
        redraw();
      }, { intent: spec.flip ? "primary" : undefined, title: "reverse-complemented into the assembly" })
    );
    panel.appendChild(flipRow);

    if (state.active > 0) {
      panel.appendChild(
        U().button("Remove this fragment", () => {
          state.tabs.splice(state.active, 1);
          state.active = Math.max(0, state.active - 1);
          state.render();
        }, { icon: "trash" })
      );
    }

    panel.appendChild(h("div", { className: "ove-ad-foot" }, AP().describe(spec, deps())));
    paint();
  }

  function emptyMessage(spec) {
    if (spec.method === "enzymes") return "Pick enzymes that cut this sequence.";
    if (spec.method === "region") return "Give a region — type the numbers, or select on the map and press Use selection.";
    if (spec.method === "primers") return "Paste both primers to see what they amplify.";
    return "Nothing to show.";
  }

  function enzymeControls(spec, redraw) {
    const sd = spec.source;
    const cutters = D()
      .COMMON_ENZYMES.map((name) => {
        let n = 0;
        try {
          n = D().cutPositions(sd, [name]).length;
        } catch (e) {
          n = 0;
        }
        return { name, n };
      })
      .filter((c) => c.n > 0);
    const box = U().h("div", {});
    [0, 1].forEach((slot) => {
      const options = [{ value: "", label: slot ? "(none)" : "choose an enzyme" }].concat(
        cutters.map((c) => ({ value: c.name, label: `${c.name} (${c.n} site${c.n === 1 ? "" : "s"})` }))
      );
      const sel = U().select(options, spec.enzymes[slot] || "", { width: 300 });
      sel.select.addEventListener("change", () => {
        spec.enzymes[slot] = sel.select.value;
        spec.choice = 0;
        redraw();
      });
      box.appendChild(U().field(slot === 0 ? "Cut with" : "and", sel.el));
    });
    return box;
  }

  function regionControls(spec, redraw) {
    const h = U().h;
    const n = spec.source.sequence.length;
    // the boxes keep what was typed, not just what parsed: filling the first
    // one re-renders the panel, and a half-entered region must survive that
    spec.regionText = spec.regionText || { from: "", to: "" };
    const from = U().numberInput(spec.regionText.from, { min: 1, max: n, width: 90 });
    const to = U().numberInput(spec.regionText.to, { min: 1, max: n, width: 90 });
    const commit = () => {
      spec.regionText = { from: from.value, to: to.value };
      const a = parseInt(from.value, 10);
      const b = parseInt(to.value, 10);
      spec.region = a >= 1 && b >= 1 && a <= n && b <= n ? { start: a - 1, end: b - 1 } : null;
      spec.choice = 0;
      redraw();
    };
    from.addEventListener("change", commit);
    to.addEventListener("change", commit);
    const useSel = U().button("Use selection", () => {
      const sel = currentSelection(spec);
      if (!sel) return U().toast("Nothing selected — drag across the Sequence or Linear view first", "warning");
      spec.region = { start: sel.start, end: sel.end };
      spec.regionText = { from: String(sel.start + 1), to: String(sel.end + 1) };
      spec.choice = 0;
      redraw();
    });
    return h(
      "div",
      {},
      U().row(h("span", { className: "ove-ad-label" }, "Region"), from, h("span", {}, "to"), to, useSel),
      h("div", { className: "ove-cl-hint" }, "Primers for this region are designed once every fragment is in.")
    );
  }

  // the region the user is pointing at: the designer's own map, or the tab the
  // sequence came from
  function currentSelection(spec) {
    const ok = (s) =>
      s && typeof s.start === "number" && s.start >= 0 && typeof s.end === "number" && s.end >= 0 ? s : null;
    let sel = null;
    try {
      sel = ok(state.probe.getState().selectionLayer);
    } catch (e) {
      /* not mounted */
    }
    if (!sel) {
      const doc = (window.oveTabs.docs || []).find((d) => d.id === spec.docId);
      if (doc && doc.editor) {
        try {
          sel = ok(doc.editor.getState().selectionLayer);
        } catch (e) {
          /* tearing down */
        }
      }
    }
    return sel;
  }

  function primerControls(spec, redraw) {
    const h = U().h;
    const box = h("div", {});
    [["Forward primer", "forward", 0], ["Reverse primer", "reverse", 1]].forEach(([label, key, nth]) => {
      box.appendChild(h("div", { className: "ove-ad-label" }, label));
      box.appendChild(primerBox(spec, key, nth, redraw));
    });
    return box;
  }

  // Name box with a filtering dropdown of the primers already in the file:
  // pick one to fill in its sequence, or type a new name and paste the bases.
  function primerBox(spec, key, nth, redraw) {
    const h = U().h;
    const slot = spec[key];
    const name = U().textInput(slot.name, {
      placeholder: `${AP().nextPrimerName(spec.source, nth)}  (optional — or pick an existing primer)`,
      width: 330,
    });
    const seq = U().textArea(slot.sequence, { placeholder: "paste the primer sequence, 5' → 3'", rows: 2 });
    seq.classList.add("ove-cl-mono");
    const menu = h("div", { className: "ove-ad-menu" });
    const note = h("div", { className: "ove-cl-hint" });

    const refresh = () => {
      const bases = seq.value.replace(/[^A-Za-z]/g, "").toUpperCase();
      const known = AP()
        .primersOf(spec.source)
        .find((p) => p.name.toLowerCase() === name.value.trim().toLowerCase());
      note.textContent = bases
        ? `${slot.name || AP().nextPrimerName(spec.source, nth)}: ${bases.length} nt, Tm ${U().fmt(D().tm(bases))} °C` +
          (known ? "  (from the file)" : "  (new primer)")
        : "";
    };

    const showMenu = () => {
      const typed = name.value.trim().toLowerCase();
      const hits = AP()
        .primersOf(spec.source)
        .filter((p) => !typed || p.name.toLowerCase().includes(typed));
      menu.innerHTML = "";
      if (!hits.length) return (menu.style.display = "none");
      hits.forEach((p) => {
        const row = h(
          "div",
          {
            className: "ove-ad-menu-row",
            onmousedown: (e) => {
              e.preventDefault();
              slot.name = p.name;
              slot.sequence = p.sequence;
              name.value = p.name;
              seq.value = p.sequence;
              menu.style.display = "none";
              redraw();
            },
          },
          h("span", {}, p.name),
          h("span", { className: "ove-ad-menu-seq" }, p.sequence.slice(0, 18) + (p.sequence.length > 18 ? "…" : ""))
        );
        menu.appendChild(row);
      });
      menu.style.display = "";
    };

    name.addEventListener("focus", showMenu);
    name.addEventListener("input", () => {
      slot.name = name.value.trim();
      showMenu();
      refresh();
    });
    name.addEventListener("blur", () => setTimeout(() => (menu.style.display = "none"), 120));
    seq.addEventListener("input", () => {
      slot.sequence = seq.value;
      refresh();
    });
    seq.addEventListener("change", redraw);
    refresh();
    return h("div", { className: "ove-ad-primer" }, h("div", { className: "ove-ad-combo" }, name, menu), seq, note);
  }

  // ------------------------------------------------------------- product
  // A colour per piece, so the vector and each fragment are told apart at a
  // glance. View-only: these never reach the saved file.
  const PIECE_COLORS = ["#7961DB", "#29A634", "#D9822B", "#2965CC", "#D13913", "#00B3A4", "#9BBF30"];

  function pieceAnnotations(result, pieces) {
    const out = [];
    let at = 0;
    pieces.forEach((p, i) => {
      const len = p.seqData.sequence.length;
      out.push({
        id: `ove-ad-piece-${i}`,
        name: i === 0 ? `${p.seqData.name} (vector)` : p.seqData.name,
        type: "misc_feature",
        start: at,
        end: at + len - 1,
        forward: true,
        strand: 1,
        color: PIECE_COLORS[i % PIECE_COLORS.length],
        notes: {},
      });
      at += len;
    });
    return out;
  }

  function renderProduct(mapHost, panel) {
    const pieces = state.tabs.map((t) => ({
      seqData: AP().pieceSeqData(t.spec, deps()),
      reverse: false, // the flip is already baked into the piece
      spec: t.spec,
    }));
    const missing = pieces.filter((p) => !p.seqData);
    if (missing.length || pieces.length < 2) {
      try {
        state.probe && state.probe.close();
      } catch (e) {
        /* already gone */
      }
      mapHost.innerHTML = "";
      state.probe = null;
      state.mapKind = null;
      panel.appendChild(
        U().callout(
          pieces.length < 2
            ? "Add at least one fragment — an assembly needs a vector and something to put in it."
            : "Every tab needs a piece chosen before the product can be built.",
          "warning"
        )
      );
      return;
    }

    const nameInput = U().textInput(state.productName, { width: 280 });
    nameInput.addEventListener("input", () => (state.productName = nameInput.value));
    const overlap = U().numberInput(state.overlap, { min: 15, max: 60 });
    overlap.addEventListener("change", () => {
      state.overlap = +overlap.value || 25;
      state.render();
    });
    panel.appendChild(U().row(U().field("Product name", nameInput), U().field("Overlap", overlap, "bp of homology at each join")));

    let result;
    try {
      result = D().designGibson(pieces, {
        overlap: state.overlap,
        targetTm: state.targetTm,
        circular: true,
        vectorHasPrimers: state.tabs[0].spec.method === "region" || state.tabs[0].spec.method === "primers",
        name: state.productName,
      });
    } catch (e) {
      panel.appendChild(U().callout(`Could not assemble: ${e.message}`, "danger"));
      return;
    }

    // what the pieces really share once the tails are on them
    const withTails = result.pieces.map((p, i) => {
      const base = pieces[i].seqData.sequence;
      const f = (p.primers[0] && p.primers[0].seq) || "";
      const r = (p.primers[1] && p.primers[1].seq) || "";
      const fTail = f.slice(0, f.length - f.replace(/^[a-z]+/, "").length);
      const rTail = r.slice(0, r.length - r.replace(/^[a-z]+/, "").length);
      return { name: p.name, sequence: fTail.toUpperCase() + base + D().revcomp(rTail).toUpperCase() };
    });
    const joins = PV().homology(withTails, { circular: true, tm: D().tm });
    const faults = PV().problems(joins, { minOverlap: Math.min(15, state.overlap) });

    mapEditor("product", mapHost).updateEditor({
      sequenceData: {
        ...result.construct,
        name: state.productName,
        lineageAnnotations: pieceAnnotations(result, pieces),
      },
      panelsShown: [
        [
          { id: "circular", name: "Map", active: true },
          { id: "rail", name: "Linear" },
          { id: "sequence", name: "Sequence" },
        ],
      ],
      selectionLayer: { start: -1, end: -1 },
    });

    panel.appendChild(
      U().section(
        "Pieces",
        U().table(
          [
            {
              title: "",
              render: (_, i) =>
                U().h("span", {
                  className: "ove-ad-swatch",
                  style: { background: PIECE_COLORS[i % PIECE_COLORS.length] },
                }),
            },
            { title: "#", render: (_, i) => (i === 0 ? "vector" : i) },
            { title: "Piece", render: (p) => p.seqData.name },
            { title: "From", render: (p) => p.spec.source.name },
            { title: "How", render: (p) => methodLabel(p.spec) },
            { title: "Size", render: (p) => `${p.seqData.sequence.length} bp` },
          ],
          pieces
        )
      )
    );

    faults.forEach((f) => panel.appendChild(U().callout(f.text, f.level)));
    panel.appendChild(
      U().section(
        "Junctions",
        U().table(
          [
            { title: "Junction", render: (j) => `${j.after} → ${j.before}` },
            { title: "Shared", render: (j) => `${j.length} nt` },
            { title: "Tm", render: (j) => `${U().fmt(j.tm)} °C` },
            { title: "GC", render: (j) => `${Math.round(j.gc)}%` },
          ],
          joins
        )
      )
    );

    const primerRows = [];
    result.pieces.forEach((p) =>
      (p.primers || []).forEach((pr) => primerRows.push({ piece: p.name, ...pr }))
    );
    if (primerRows.length) {
      panel.appendChild(
        U().section(
          "Primers to order",
          U().table(
            [
              { title: "Name", render: (p) => p.name },
              { title: "Sequence", render: (p) => U().primerSpan(p.seq.match(/^[a-z]*/)[0], p.seq.replace(/^[a-z]*/, "")) },
              { title: "nt", render: (p) => p.seq.length },
              { title: "Anneal Tm", render: (p) => `${U().fmt(p.tm)} °C` },
            ],
            primerRows
          )
        )
      );
    }

    panel.appendChild(
      U().row(
        U().button(
          `Create ${result.construct.sequence.length} bp product`,
          async () => {
            await window.api.send("ove_assemblyProduct", {
              ...result.construct,
              name: state.productName,
            });
            U().toast(`${state.productName} opened in the editor window`);
          },
          { intent: "primary", small: false }
        ),
        U().button("Copy primers", () =>
          U().copyText(
            primerRows.map((p) => `${p.name}\t${p.seq.toUpperCase()}\t${p.seq.length} nt`).join("\n"),
            "Primers copied"
          )
        )
      )
    );
  }

  function methodLabel(spec) {
    if (spec.method === "whole") return "whole";
    if (spec.method === "enzymes") return `cut ${(spec.enzymes || []).filter(Boolean).join(" + ")}`;
    if (spec.method === "region") return "PCR (region)";
    return "PCR (own primers)";
  }

  window.oveAssemblyDesigner = { open, boot };
})();
