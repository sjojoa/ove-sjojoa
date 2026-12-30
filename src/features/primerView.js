// The primer hybridisation view: one panel, used everywhere a primer's bases
// are entered.
//
// The primer's sequence is the control. Type a base onto the 3' end or trim
// one off the 5' end and the binding sites, the per-base pairing and the
// annealing temperature all follow — which is how primers are actually edited,
// rather than by retyping a finished oligo into a dialog. Three states are
// kept visually distinct on purpose: paired, mispaired, and 5' tail. A tail is
// not an error, and a panel that reddens one makes a perfectly good cloning
// primer look broken.
//
// Pure placement lives in features/primerHybridization.js; this is the view
// over it, plus the parameters that decide which sites it reports.
(function () {
  const H = () => window.ovePrimerHybridization;
  const ui = () => window.oveCloningUI;
  const STORE_KEY = "ove.primerParams";

  // ------------------------------------------------------------- parameters
  // Per sequence, from a default set that newly opened files start with. The
  // defaults outlive the window; a sequence's own overrides do not, because
  // they belong to the primer being worked on rather than to the file.
  const perDoc = new Map();

  function defaults() {
    const base = Object.assign({}, H().DEFAULT_PARAMS);
    try {
      const saved = JSON.parse(window.localStorage.getItem(STORE_KEY) || "{}");
      Object.keys(base).forEach((k) => {
        if (saved[k] !== undefined && typeof saved[k] === typeof base[k]) base[k] = saved[k];
      });
    } catch (e) {
      /* no stored defaults, or storage unavailable */
    }
    return base;
  }

  function paramsFor(docKey) {
    if (!perDoc.has(docKey)) perDoc.set(docKey, defaults());
    return perDoc.get(docKey);
  }

  function saveDefaults(params) {
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify(params));
    } catch (e) {
      /* storage unavailable; the current window still has them */
    }
  }

  // ----------------------------------------------------------------- pieces
  const oneBased = (n) => n + 1;

  function goToSite(site) {
    const doc = window.oveTabs && window.oveTabs.getActive();
    if (!doc || !doc.editor) return;
    doc.editor.updateEditor({
      selectionLayer: { start: site.start, end: site.end, forceUpdate: Date.now() },
      caretPosition: -1,
    });
  }

  const COMP = { A: "T", T: "A", G: "C", C: "G", N: "N", R: "Y", Y: "R", K: "M", M: "K", S: "S", W: "W", B: "V", V: "B", D: "H", H: "D" };
  const complementOf = (b) => COMP[String(b || "").toUpperCase()] || b;

  const SVGNS = "http://www.w3.org/2000/svg";
  const svg = (tag, attrs) => {
    const el = document.createElementNS(SVGNS, tag);
    Object.entries(attrs || {}).forEach(([k, v]) => el.setAttribute(k, v));
    return el;
  };

  // The outline of the primer: one closed path, whatever the primer is doing.
  //
  // Drawn in grid units — x counts columns, y counts rows — over a viewBox
  // stretched to the text it sits on, so it lines up with the bases without
  // anything being measured. It is one path rather than a border per base
  // because a base with nowhere to sit still belongs to the same oligo: the
  // outline steps up and over an extra base, and steps up to carry an
  // unpaired 3' tip, instead of leaving either in a box of its own.
  //
  //   cols      what each column of the primer is doing
  //   first/last    the columns the primer spans
  //   insertAt      column indices an extra base falls in front of
  //   upper         whether there is a row above to step up into
  function arrowPath(cols, first, last, insertAt, pointsRight, upper) {
    const LOW_TOP = upper + 0.08;
    const LOW_BOT = upper + 0.92;
    const UP_TOP = 0.08;
    const UP_BOT = 0.92;
    const isUp = (i) => cols[i] && cols[i].state === "overhang3";
    const top = (i) => (isUp(i) ? UP_TOP : LOW_TOP);
    const bot = (i) => (isUp(i) ? UP_BOT : LOW_BOT);
    // The 3' end tapers to a point and the 5' end is square. The taper
    // hangs off the end of the bases rather than starting inside them: the
    // box has to reach the last letter, or the head cuts across it.
    const headRight = pointsRight;
    const TAPER = 1.8;
    const xLeft = first;
    const xRight = last + 1;
    const pts = [];
    const at = (x, y) => pts.push([x, y]);

    // --- along the top, left to right
    let y = top(first);
    at(xLeft, y);
    for (let i = first; i <= last; i++) {
      if (insertAt.indexOf(i) !== -1) {
        // a chimney straddling the join between this column and the one
        // before it, so the extra base is inside the same outline
        at(i - 0.7, y);
        at(i - 0.7, UP_TOP);
        at(i + 0.7, UP_TOP);
        at(i + 0.7, y);
      }
      const t = top(i);
      if (t !== y) {
        at(i, y);
        at(i, t);
        y = t;
      }
    }
    at(xRight, y);
    // --- the point, beyond the last base
    const yMid = (y + bot(headRight ? last : first)) / 2;
    if (headRight) at(xRight + TAPER, yMid);
    // --- back along the bottom, right to left
    let y2 = bot(last);
    at(xRight, y2);
    for (let i = last; i >= first; i--) {
      const b = bot(i);
      if (b !== y2) {
        at(i + 1, y2);
        at(i + 1, b);
        y2 = b;
      }
      if (cols[i] && cols[i].state === "skipped") {
        // the floor lifts over a base the primer skips, rather than the
        // outline running straight past a gap as if nothing were missing
        at(i + 1, y2);
        at(i + 1, y2 - 0.42);
        at(i, y2 - 0.42);
        at(i, y2);
      }
    }
    at(xLeft, y2);
    if (!headRight) at(xLeft - TAPER, yMid);
    const outline = `M ${pts.map(([x, yy]) => `${x.toFixed(2)} ${yy.toFixed(3)}`).join(" L ")} Z`;
    // A short tick rising from the floor at each insertion, marking which join
    // of the primer the extra base belongs to: the chimney says there is one,
    // the tick says where it goes. It rises from the template-facing edge
    // because the join it points at is a join in the template, and it sits on
    // the boundary between two character cells, so it never crosses a letter.
    const TICK = 0.35;
    const ticks = insertAt
      .map(
        (i) =>
          `M ${i.toFixed(2)} ${LOW_BOT.toFixed(3)} L ${i.toFixed(2)} ${(LOW_BOT - TICK).toFixed(3)}`
      )
      .join(" ");
    return ticks ? `${outline} ${ticks}` : outline;
  }

  // The duplex drawn the way it is drawn on a bench: both strands of the
  // template running left to right in map order, and the primer in an arrow
  // over the strand it anneals to — above for a top-strand primer, below for
  // one on the bottom strand, pointing the way it extends.
  //
  // Everything is laid out in template order rather than the primer's, so the
  // sequence under the arrow reads the same here as it does on the map. Only
  // an extra base in the primer leaves that order, because it has no template
  // position of its own; the outline steps up to collect it.
  function alignmentBlock(site, primer, template, isCircular) {
    const { h } = ui();
    const cols = H().alignmentColumns(site, primer, template, isCircular);
    const seq = String(template || "").toUpperCase();
    const pointsRight = !site.bottomStrand;
    const ordered = site.bottomStrand ? cols.slice().reverse() : cols;

    // An inserted base holds no template position, so it comes out of the row
    // and is remembered as sitting between the two columns it fell between.
    const flow = [];
    const lifted = [];
    const insertAt = [];
    ordered.forEach((c) => {
      if (c.state === "insertion") {
        insertAt.push(flow.length);
        lifted.push({ at: flow.length, base: c.base, boxed: true });
        return;
      }
      // it keeps its column -- it is sitting over that template base -- but
      // its letter is drawn on the line above, inside the stepped-up outline
      if (c.state === "overhang3") lifted.push({ at: flow.length, base: c.base });
      flow.push(c);
    });

    const isPrimer = (c) => c.onSite;
    const firstOf = (test) => flow.findIndex(test);
    const lastOf = (test) => {
      let at = -1;
      flow.forEach((c, i) => {
        if (test(c)) at = i;
      });
      return at;
    };
    const pFirst = firstOf(isPrimer);
    const pLast = lastOf(isPrimer);
    // a row above is needed for anything the duplex line cannot hold
    const upper = lifted.length ? 1 : 0;

    const cell = (text, cls) =>
      h("span", { className: `ove-ar-cell${cls ? ` ${cls}` : ""}` }, text == null ? " " : text);

    // ------------------------------------------------------------ the arrow
    const primerRow = h(
      "div",
      { className: "ove-ar-row ove-ar-primer" },
      flow.map((c) => {
        if (!isPrimer(c) || c.state === "overhang3" || c.state === "skipped") {
          return cell(" ", "");
        }
        const parts = ["ove-ar-base"];
        if (c.state === "mismatch") parts.push("ove-ph-bad");
        if (c.state === "tail") parts.push("ove-ar-tailcell");
        return cell(c.base, parts.join(" "));
      })
    );

    // bases with no column of their own: the extra base of a bulge, and the
    // unpaired tip the outline steps up to carry
    const looseRow = lifted.length
      ? h(
          "div",
          { className: "ove-ar-row ove-ar-loose-row" },
          lifted.map((l) =>
            h(
              "span",
              {
                className: l.boxed ? "ove-ar-insert" : "ove-ar-loose",
                style: { left: l.boxed ? `calc(${l.at}ch - 0.5ch)` : `${l.at}ch` },
              },
              l.base
            )
          )
        )
      : null;

    const outline =
      pFirst < 0
        ? null
        : (() => {
            const box = svg("svg", {
              class: "ove-ar-outline",
              viewBox: `0 0 ${flow.length} ${upper + 1}`,
              preserveAspectRatio: "none",
              "aria-hidden": "true",
            });
            // in ch, so the grid and the outline share one unit; the class
            // carries the same monospace font, or a ch here would be the
            // panel's font and everything would slide. The height is 100% of
            // the rows it covers (CSS), so one viewBox unit is one row
            // whatever the line height is.
            box.style.width = `${flow.length}ch`;
            // A bottom-strand primer is drawn under the duplex, so anything
            // the outline has to step up for steps down instead: same path,
            // flipped, with the spare row on the far side of the bases.
            const g = svg("g", {
              transform: site.bottomStrand ? `translate(0 ${upper + 1}) scale(1 -1)` : "",
            });
            g.appendChild(
              svg("path", {
                d: arrowPath(flow, pFirst, pLast, insertAt, pointsRight, upper),
                fill: "none",
                "stroke-width": "1.5",
                "stroke-linejoin": "round",
                "vector-effect": "non-scaling-stroke",
              })
            );
            box.appendChild(g);
            return box;
          })();

    const arrowBox = h(
      "div",
      { className: "ove-ar-box" },
      site.bottomStrand ? [primerRow, looseRow] : [looseRow, primerRow],
      outline
    );

    // ------------------------------------------------------- the two strands
    const strandRow = (bottom) =>
      h(
        "div",
        { className: `ove-ar-row ove-ar-strand${bottom ? " ove-ar-bottom" : ""}` },
        flow.map((c) => {
          const top = c.templateIndex == null ? null : seq[c.templateIndex];
          const base = top == null ? " " : bottom ? complementOf(top) : top;
          // the strand this primer anneals to is the one worth reading
          const anneals = bottom !== site.bottomStrand;
          const cls =
            !c.onSite || c.state === "tail"
              ? "ove-ph-context"
              : anneals && (c.state === "skipped" || c.state === "mismatch")
              ? "ove-ph-bad"
              : anneals
              ? "ove-ph-template"
              : "ove-ph-context";
          return cell(base, cls);
        })
      );

    const strandNote = site.bottomStrand
      ? `template ${oneBased(site.end)} → ${oneBased(site.start)} · the primer anneals to the top strand and extends leftwards on the map`
      : `template ${oneBased(site.start)} → ${oneBased(site.end)} · top strand`;

    const stack = site.bottomStrand
      ? [strandRow(false), strandRow(true), arrowBox]
      : [arrowBox, strandRow(false), strandRow(true)];

    return h(
      "div",
      { className: "ove-ph-align" },
      h(
        "div",
        { className: "ove-ph-alignscroll ove-ar-grid" },
        stack
      ),
      h("div", { className: "ove-ph-strandnote" }, strandNote)
    );
  }


  // ------------------------------------------------------------------- view
  // { el, getBases, setBases, getSite, getSites, refresh, setTemplate }
  function create(options) {
    const opts = options || {};
    const U = ui();
    const { h, button, checkbox, numberInput } = U;
    let bases = opts.bases || "";
    let activeIndex = 0;
    let result = { sites: [], reason: null };
    let timer = null;

    const docKey = opts.docKey || "default";
    let params = paramsFor(docKey);

    const input = h("textarea", {
      className: "bp3-input bp3-fill ove-cl-mono ove-ph-input",
      rows: opts.rows || 2,
      spellcheck: false,
      placeholder: opts.placeholder || "Primer bases, 5′→3′ (a 5′ tail is fine)",
    });
    input.value = bases;

    const stats = h("div", { className: "ove-ph-stats" });
    const alignHost = h("div", { className: "ove-ph-alignhost" });
    const sitesHost = h("div", { className: "ove-ph-sites" });
    const message = h("div", {});

    // -------------------------------------------------- parameters panel
    const min3 = numberInput(params.minMatch3Prime, { min: 6, max: 60, width: 64 });
    const isolated = checkbox(" Allow a single isolated mismatch", params.allowIsolatedMismatch);
    const minTm = numberInput(params.minTm, { min: 0, max: 90, width: 64 });
    const only5 = checkbox(" Also show sites that pair at the 5′ end only", params.show5PrimeOnly);
    const min5 = numberInput(params.minMatch5Prime, { min: 6, max: 60, width: 64 });

    function readParams() {
      params = {
        minMatch3Prime: Math.max(2, +min3.value || H().DEFAULT_PARAMS.minMatch3Prime),
        allowIsolatedMismatch: !!isolated.input.checked,
        minTm: Math.max(0, +minTm.value || 0),
        show5PrimeOnly: !!only5.input.checked,
        minMatch5Prime: Math.max(2, +min5.value || H().DEFAULT_PARAMS.minMatch5Prime),
      };
      perDoc.set(docKey, params);
      min5.disabled = !params.show5PrimeOnly;
      compute();
    }
    [min3, minTm, min5].forEach((el) => el.addEventListener("change", readParams));
    [isolated.input, only5.input].forEach((el) => el.addEventListener("change", readParams));

    function writeParams(next) {
      min3.value = next.minMatch3Prime;
      isolated.input.checked = next.allowIsolatedMismatch;
      minTm.value = next.minTm;
      only5.input.checked = next.show5PrimeOnly;
      min5.value = next.minMatch5Prime;
      readParams();
    }

    const paramsPanel = h(
      "div",
      { className: "ove-ph-params", style: { display: "none" } },
      h(
        "div",
        { className: "ove-ph-param-row" },
        min3,
        h("span", {}, "bases at the 3′ end must pair"),
        h("span", { className: "ove-cl-hint" }, "the end a polymerase extends from")
      ),
      h("div", { className: "ove-ph-param-row" }, isolated.el, h("span", { className: "ove-cl-hint" }, "one mismatch inside that stretch, with pairing bases either side")),
      h(
        "div",
        { className: "ove-ph-param-row" },
        minTm,
        h("span", {}, "°C minimum melting temperature of the paired stretch")
      ),
      h("div", { className: "ove-ph-param-row" }, only5.el),
      h(
        "div",
        { className: "ove-ph-param-row" },
        min5,
        h("span", {}, "bases at the 5′ end, for those"),
        h("span", { className: "ove-cl-hint" }, "no product comes off them")
      ),
      h(
        "div",
        { className: "ove-ph-param-row" },
        button("Reset", () => writeParams(defaults()), { minimal: true }),
        button(
          "Use as default for new files",
          () => {
            saveDefaults(params);
            U.toast("Saved as the default hybridisation parameters");
          },
          { minimal: true, icon: "floppy-disk" }
        )
      ),
      // what every Tm in this view assumes, next to the parameters rather
      // than in the summary, which is read at a glance (#62)
      (() => {
        const note = window.oveTmNote;
        if (!note) return null;
        const where = window.oveSelectionStats;
        return h(
          "div",
          { className: "ove-ph-param-row" },
          h(
            "a",
            {
              className: "ove-ph-tmnote",
              title: "What this melting temperature assumes",
              onclick: () => where && where.showConditions && where.showConditions(),
            },
            note.shortNote()
          )
        );
      })()
    );
    const paramsToggle = button(
      "Parameters",
      () => {
        const open = paramsPanel.style.display === "none";
        paramsPanel.style.display = open ? "" : "none";
        paramsToggle.classList.toggle("bp3-active", open);
      },
      { minimal: true, icon: "cog", title: "Which binding sites are reported" }
    );

    // ------------------------------------------------------------ actions
    function setBases(next, { silent } = {}) {
      bases = next || "";
      input.value = bases;
      activeIndex = 0;
      if (!silent) compute();
    }

    const flip = () => {
      const clean = String(input.value || "").replace(/[^A-Za-z]/g, "");
      if (!clean) return;
      setBases(H().reverseComplement(clean));
      input.focus();
    };

    // ------------------------------------------------------------ render
    function template() {
      return (typeof opts.template === "function" ? opts.template() : opts.template) || "";
    }
    function isCircular() {
      return !!(typeof opts.isCircular === "function" ? opts.isCircular() : opts.isCircular);
    }

    function renderStats() {
      const D = window.dnaTools;
      const clean = String(input.value || "").replace(/[^A-Za-z]/g, "");
      stats.innerHTML = "";
      if (!clean.length) return;
      const site = result.sites[activeIndex];
      const chips = [`${clean.length} nt`];
      if (D) chips.push(`${D.gcPercent(clean).toFixed(0)} % GC`);
      if (site) {
        // the Tm is the nearest-neighbour Tm of the paired stretch taken as a
        // perfect duplex, so a site with a mismatch in it reads high: say so
        // rather than quoting a number that looks exact
        chips.push(
          `Tm ${Number.isFinite(site.tm) ? site.tm.toFixed(1) : "–"} °C` +
            (site.mismatchCount || site.indel
              ? " (as if perfectly paired)"
              : site.tailLength || site.overhang3Length
              ? " (paired stretch)"
              : "")
        );
        // the end a polymerase extends from is not pairing: say so plainly,
        // because whether it still primes is a question about the enzyme
        if (site.overhang3Length) {
          chips.push(
            `${site.overhang3Length} nt unpaired at the 3′ end — needs a proofreading polymerase`
          );
        }
        // on a 5'-anchored site the unpaired stretch hangs off the 3' end,
        // which is the end that matters: say which end it is
        if (site.tailLength) {
          chips.push(`${site.tailLength} nt ${site.fivePrimeOnly ? "3′" : "5′"} tail`);
        }
        if (site.mismatchCount) {
          chips.push(
            `${site.mismatchCount} mismatch${site.mismatchCount > 1 ? "es" : ""}`
          );
        }
        if (site.indel) {
          chips.push(
            site.indel.kind === "insertion"
              ? "1 base inserted (bulge)"
              : "1 template base skipped"
          );
        }
      } else if (D) {
        const t = D.tm(clean);
        if (Number.isFinite(t)) chips.push(`Tm ${t.toFixed(1)} °C (whole oligo)`);
      }
      // how tightly the last five bases stack: a 3' end that is too stable
      // primes off partial matches somewhere else on the template
      if (D && D.endStability && clean.length >= 5) {
        chips.push(`3′ ΔG ${D.endStability(clean).toFixed(1)} kcal/mol`);
      }
      chips.forEach((c) => stats.appendChild(h("span", { className: "ove-ph-chip" }, c)));
      // A Tm means nothing without the buffer it was computed at, but that
      // sentence is long and the summary is read at a glance, so it lives
      // with the parameters it describes (#62). Same wording and the same
      // dialog as the status bar, so the two cannot disagree (#27).
    }

    function renderSites() {
      const { table } = U;
      sitesHost.innerHTML = "";
      alignHost.innerHTML = "";
      message.innerHTML = "";
      const clean = String(input.value || "").replace(/[^A-Za-z]/g, "");
      if (!clean) return;
      if (!result.sites.length) {
        message.appendChild(U.callout("No binding site found.", "warning"));
        const note = typeof opts.noSiteNote === "function" ? opts.noSiteNote() : null;
        if (note) message.appendChild(U.callout(note, "warning"));
        // The commonest reason a real primer finds nothing is that its 3' end
        // does not pair — a primer designed against a different template, or
        // a mutagenic one. That site is worth naming even though no product
        // comes off it, rather than leaving "no binding site" as the whole
        // story behind a parameter nobody has turned on.
        if (!params.show5PrimeOnly) {
          const probe = H().findSites(template(), clean, {
            isCircular: isCircular(),
            params: Object.assign({}, params, { show5PrimeOnly: true }),
          });
          const best = probe.sites[0];
          if (best) {
            message.appendChild(
              U.callout(
                h(
                  "div",
                  {},
                  h(
                    "div",
                    {},
                    `${best.annealLength} bases do pair, at ${oneBased(best.start)}–${oneBased(best.end)} on the ` +
                      `${best.bottomStrand ? "bottom" : "top"} strand, but the 3′ end does not — so nothing extends from here.`
                  ),
                  button(
                    "Show 5′-end-only sites",
                    () => writeParams(Object.assign({}, params, { show5PrimeOnly: true })),
                    { minimal: true, icon: "eye-open" }
                  )
                ),
                "primary"
              )
            );
          }
        }
        return;
      }
      if (activeIndex >= result.sites.length) activeIndex = 0;
      const site = result.sites[activeIndex];

      alignHost.appendChild(alignmentBlock(site, clean, template(), isCircular()));

      const count = result.sites.length;
      // A counter rather than a sentence: which site is on screen out of how
      // many there are, the way a sequence viewer states it (#62). The
      // details sit next to it so one line answers where and how well.
      const step = (d) => {
        activeIndex = (activeIndex + d + count) % count;
        renderStats();
        renderSites();
        notifySite();
      };
      const head = h(
        "div",
        { className: "ove-ph-siteshead" },
        h("span", { className: "ove-ph-sitecount" }, `Binding site: (${activeIndex + 1}/${count})`)
      );
      if (count > 1) {
        head.appendChild(button("", () => step(-1), { minimal: true, icon: "chevron-left", title: "Previous binding site" }));
        head.appendChild(button("", () => step(1), { minimal: true, icon: "chevron-right", title: "Next binding site" }));
      }
      head.appendChild(
        h(
          "span",
          { className: "ove-ph-sitewhere" },
          `${oneBased(site.start)} .. ${oneBased(site.end)} · ` +
            `${site.bottomStrand ? "bottom" : "top"} strand · ` +
            `${site.annealLength} nt pairing` +
            (site.overhang3Length ? ` · ${site.overhang3Length} nt unpaired at the 3′ end` : "") +
            (site.mismatchCount ? ` · ${site.mismatchCount} mismatch${site.mismatchCount > 1 ? "es" : ""}` : "") +
            (site.indel
              ? site.indel.kind === "insertion"
                ? " · 1 base inserted"
                : " · 1 template base skipped"
              : "") +
            (site.fivePrimeOnly ? " · 3′ end unpaired" : "")
        )
      );
      head.appendChild(
        button("Go to", () => goToSite(site), {
          minimal: true,
          icon: "locate",
          title: "Select this site in the editor",
        })
      );
      sitesHost.appendChild(head);
      if (count === 1) return;
      sitesHost.appendChild(
        table(
          [
            { title: "Position", render: (r) => `${oneBased(r.start)}–${oneBased(r.end)}` },
            { title: "Strand", render: (r) => (r.bottomStrand ? "bottom (←)" : "top (→)") },
            { title: "Pairs", render: (r) => `${r.annealLength} nt${r.tailLength ? ` + ${r.tailLength} tail` : ""}` },
            {
              title: "Mismatches",
              render: (r) =>
                r.fivePrimeOnly
                  ? h("span", { className: "ove-cl-warn" }, "3′ end unpaired")
                  : r.mismatchCount
                  ? h("span", { className: "ove-cl-warn" }, String(r.mismatchCount))
                  : h("span", { className: "ove-cl-ok" }, "0"),
            },
            {
              title: "Tm",
              render: (r) =>
                Number.isFinite(r.tm) ? `${r.mismatchCount ? "~" : ""}${r.tm.toFixed(1)} °C` : "–",
            },
            {
              title: "",
              render: (r) =>
                button("Go to", () => goToSite(r), { minimal: true, icon: "locate", title: "Select this site in the editor" }),
            },
          ],
          result.sites,
          {
            selectedIndex: activeIndex,
            onSelect: (row, i) => {
              activeIndex = i;
              renderStats();
              renderSites();
              notifySite();
            },
          }
        )
      );
      if (!result.sites[0].fivePrimeOnly) {
        sitesHost.appendChild(
          U.callout("More than one site: this primer can prime in several places, which is the usual reason for extra bands.", "warning")
        );
      }
    }

    // Hosts that mirror the chosen site somewhere else — the Add/Edit Primer
    // dialog writes it onto the annotation — need telling when it changes,
    // whether that was a new search or a different row being clicked.
    function notifySite() {
      if (opts.onSite) opts.onSite(result.sites[activeIndex] || null, result);
    }

    function compute() {
      const clean = String(input.value || "").replace(/[^A-Za-z]/g, "");
      bases = input.value;
      result = clean
        ? H().findSites(template(), clean, { isCircular: isCircular(), params })
        : { sites: [], reason: null };
      renderStats();
      renderSites();
      if (opts.onChange) opts.onChange(result, clean);
      notifySite();
    }

    input.addEventListener("input", () => {
      // debounced, so a long paste or a held-down key does not re-scan the
      // whole plasmid on every intermediate value
      window.clearTimeout(timer);
      timer = window.setTimeout(compute, 120);
    });

    const extraButtons = (opts.buttons || []).map((b) =>
      button(b.text, () => b.onClick(result.sites[activeIndex] || null, String(input.value || "").replace(/[^A-Za-z]/g, "")), b)
    );

    const rcButton = button("Reverse complement", flip, {
      icon: "swap-horizontal",
      title: "Replace the sequence with its reverse complement",
    });
    const toolbar = h("div", { className: "ove-cl-row ove-ph-toolbar" }, rcButton, paramsToggle, extraButtons);

    // Inside the Add/Edit Primer dialog the binding report is a panel of its
    // own, headed so it reads as an answer to a question, and the knobs that
    // produced it fold away under the same "Optional settings" heading the
    // dialog uses for everything else. Elsewhere — the cloning tools — the
    // view is already inside a titled panel, so it stays flat.
    const card = opts.card
      ? h(
          "div",
          { className: "ove-ph-card" },
          h("div", { className: "ove-ph-cardhead" }, "Where this primer binds"),
          message,
          sitesHost,
          h("div", { className: "ove-ph-subhead" }, "Sequence context"),
          alignHost,
          stats
        )
      : null;

    const advanced = opts.card
      ? (() => {
          // the row itself does the hiding, so the panel inside it is shown
          paramsPanel.style.display = "";
          const body = h("div", { className: "ove-ph-advbody" }, paramsPanel);
          body.style.display = "none";
          const caret = h("span", { className: "bp3-icon bp3-icon-caret-right ove-ph-caret" });
          const row = h(
            "div",
            { className: "ove-optional-setting ove-ph-advrow" },
            h(
              "div",
              {
                className: "tg-toggle-advanced-options",
                onclick: () => {
                  const open = body.style.display === "none";
                  body.style.display = open ? "" : "none";
                  caret.className = `bp3-icon bp3-icon-caret-${open ? "down" : "right"} ove-ph-caret`;
                },
              },
              caret,
              h("strong", {}, "Advanced"),
              h("span", { className: "tg-advanced-options-summary" }, "Which binding sites are reported")
            ),
            body
          );
          return row;
        })()
      : null;

    const el = h(
      "div",
      { className: `ove-ph${opts.compact ? " ove-ph-compact" : ""}${opts.card ? " ove-ph-indialog" : ""}` },
      opts.showInput === false ? null : input,
      card,
      opts.card ? h("div", { className: "ove-optional-settings-label" }, "Optional settings") : null,
      advanced,
      // the verdict comes before the numbers: a panel headed "where this
      // primer binds" has to lead with "it doesn't" when it doesn't
      opts.card ? null : message,
      opts.card ? null : toolbar,
      opts.card ? null : stats,
      opts.card ? null : paramsPanel,
      opts.card ? null : alignHost,
      opts.card ? null : sitesHost
    );

    min5.disabled = !params.show5PrimeOnly;
    if (bases) compute();

    return {
      el,
      input,
      getBases: () => String(input.value || "").replace(/[^A-Za-z]/g, ""),
      setBases,
      getSite: () => result.sites[activeIndex] || null,
      getSites: () => result.sites,
      getResult: () => result,
      refresh: compute,
      // re-draw from the sites already found, for when something outside the
      // sequence changed (the annotation's coordinates, say) and rescanning
      // the template would be wasted work
      redraw: () => {
        renderStats();
        renderSites();
      },
      focus: () => input.focus(),
    };
  }

  window.ovePrimerView = { create, defaults, paramsFor, goToSite };
})();
