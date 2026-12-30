// The hybridisation view inside the Add/Edit Primer dialog.
//
// Hooked up through OVE's own `getAdditionalEditAnnotationComps` editor prop,
// so no bundle patch is involved.
//
// A primer is its bases. Where it sits on the map is a consequence of them,
// not a second thing to keep in step by hand, so the dialog's Bind Start /
// Bind End fields are hidden (cloning.css) and the annotation follows the
// site computed from the bases: edit them and the primer moves to wherever
// those bases now bind. Upstream kept the two independent, which meant
// adding a base left the annotation behind and the dialog then marked most
// of the oligo as mismatched against a stretch of template it was never
// meant to sit on.
//
// Where the bases bind nowhere, the annotation is left where it was and the
// panel says so: no coordinates would be honest, and silently dropping the
// primer off the map would be worse.
(function () {
  let props = null;
  let host = null;
  let view = null;
  let syncTimer = null;
  let lastRange = "";
  // Strand tracking: which way the form says the primer runs, which dialog
  // that reading belongs to, and the value we ourselves last wrote (so a
  // strand set by the computed site is not mistaken for a hand flip).
  let dialogKey = null;
  let lastForward = true;
  let pendingForward = null;

  const seqData = () => (props && props.sequenceData) || {};
  const template = () => seqData().sequence || "";
  const isCircular = () => !!seqData().circular;

  const isPrimer = (p) =>
    p &&
    (p.annotationTypePlural === "primers" ||
      (p.initialValues && p.initialValues.type === "primer_bind"));

  // Shorter than this, a selection is not offered as a primer's bases (#62).
  // It would have to be deleted before anything could be typed or pasted,
  // which is worse than an empty box.
  const MIN_SELECTION_BASES = 12;

  // A primer being created rather than edited, over a range too short to be
  // one. With no selection OVE falls back to the caret and hands the dialog
  // `{ start: caret, end: caret }`, so that case is covered by the same test.
  //
  // This is the gate that matters. The editor has one of its own, on the
  // Bases field's default, but it never runs: this module seeds the field
  // from its binding-site view before that field mounts.
  function isNewEmptyRange() {
    const init = (props && props.initialValues) || {};
    if (init.id) return false;
    const start = Number(init.start !== undefined ? init.start : props.start);
    const end = Number(init.end !== undefined ? init.end : props.end);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
    return Math.abs(end - start) + 1 < MIN_SELECTION_BASES;
  }

  // What the dialog starts from: the primer's own bases if it has any, else
  // the stretch of template it is sitting on, which is what its bases would be.
  function startingBases() {
    const bases = (props.bases || "").replace(/[^A-Za-z]/g, "");
    if (bases) return bases.toUpperCase();
    if (isNewEmptyRange()) return "";
    const seq = template();
    const { forward } = props;
    // the dialog's start/end are 1-based
    const start = props.start - 1;
    const end = props.end - 1;
    if (!seq || !(start >= 0) || !(end >= 0)) return "";
    const D = window.dnaTools;
    const stretch = D
      ? D.circSlice(seq, start, end >= start ? end + 1 : end + 1 + seq.length, isCircular())
      : seq.slice(start, end + 1);
    return (forward === false ? window.ovePrimerHybridization.reverseComplement(stretch) : stretch).toUpperCase();
  }

  // Write the chosen site onto the annotation. The form's start/end are
  // 1-based (they were the fields the user used to read), the stored
  // annotation is 0-based, and redux-form is only touched when something
  // actually differs — otherwise every render would dispatch a change and
  // the form would re-render itself in a loop.
  function applySite(site) {
    if (!site || !props || !props.change) return;
    const start = site.start + 1;
    const end = site.end + 1;
    const forward = !site.bottomStrand;
    if (Number(props.start) !== start) props.change("start", start);
    if (Number(props.end) !== end) props.change("end", end);
    if ((props.forward !== false) !== forward) {
      pendingForward = forward;
      props.change("forward", forward);
    }
  }

  function build(el) {
    const U = window.oveCloningUI;
    if (!U || !window.ovePrimerView) return;
    host = el;
    el.innerHTML = "";
    lastRange = "";
    const doc = window.oveTabs && window.oveTabs.getActive();
    view = window.ovePrimerView.create({
      bases: startingBases(),
      template,
      isCircular,
      compact: true,
      // the dialog gets the panelled layout; the cloning tools stay flat
      card: true,
      // the dialog already has a Bases field; a second box showing the same
      // sequence is one box too many, and the one that went stale
      showInput: false,
      docKey: (doc && doc.id) || "default",
      placeholder: "Primer bases, 5′→3′ (a 5′ tail is fine)",
      // when nothing binds there are no coordinates to write, so say where
      // the annotation has been left instead of moving it somewhere invented
      noSiteNote: () => {
        const start = Number(props && props.start);
        const end = Number(props && props.end);
        if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
        return `The annotation stays at ${start}–${end}. Nothing here moves it, because these bases do not bind this sequence.`;
      },
      // the site is the annotation: pick a different one in the list and the
      // primer moves to it
      onSite: applySite,
      onChange: (result, bases) => {
        // keep the dialog's own Bases field in step, without touching the
        // coordinates
        const next = bases.toUpperCase();
        if (props && props.change && (props.bases || "").toUpperCase() !== next) {
          props.change("bases", next);
        }
      },
    });
    // The view carries its own heading now, so there is no collapsible
    // wrapper around it: with the coordinate fields gone this is where the
    // primer's position is shown, and it is not something to go looking for.
    el.appendChild(view.el);
  }

  // A stable ref: React re-renders this dialog on every keystroke in any of
  // its fields, and an inline ref would rebuild the view (and lose the caret)
  // each time.
  function ref(el) {
    if (!el || el === host) return;
    build(el);
  }

  // The Strand radio reads out which way the computed site runs, and doubles
  // as a reverse-complement button: flip it by hand and the bases are replaced
  // by their reverse complement, which is the primer that binds the other
  // strand of the same place. The site is then recomputed from those bases as
  // usual, so the radio ends up agreeing with itself.
  //
  // Only a flip the user made counts. A strand that came from applySite was
  // our own doing and must not complement anything, or picking a bottom-strand
  // site from the list would silently rewrite the oligo.
  function trackStrand() {
    const key = JSON.stringify((props && props.initialValues) || null);
    const forward = props.forward !== false;
    if (key !== dialogKey) {
      // a different annotation: take its strand as the starting reading
      dialogKey = key;
      lastForward = forward;
      pendingForward = null;
      return false;
    }
    if (forward === lastForward) return false;
    lastForward = forward;
    const ours = pendingForward === forward;
    pendingForward = null;
    if (ours) return false;
    const bases = (props.bases || "").replace(/[^A-Za-z]/g, "");
    const H = window.ovePrimerHybridization;
    if (!bases || !H || !props.change) return false;
    props.change("bases", H.reverseComplement(bases).toUpperCase());
    // the change re-renders the dialog, which schedules another sync; that
    // one does the rescan against the new bases
    return true;
  }

  // The dialog's Bases field is the one place bases are typed, so the view
  // follows it. Deferred out of the React render pass, because recomputing
  // calls back into the form.
  function sync() {
    if (!view || !props) return;
    if (trackStrand()) return;
    const next = (props.bases || "").replace(/[^A-Za-z]/g, "").toUpperCase();
    if (next && next !== view.getBases()) {
      view.setBases(next);
      lastRange = "";
      return;
    }
    // the coordinates moved but the bases did not: nothing to re-scan, only
    // the "these bases bind elsewhere" note to re-draw
    const range = `${props.start}:${props.end}:${props.forward}`;
    if (range !== lastRange) {
      lastRange = range;
      view.redraw();
    }
  }

  // React comes in from the patched call site, because the app does not load
  // its own copy of React — the editor bundle has it.
  function render(React, nextProps) {
    if (!isPrimer(nextProps) || !React) return null;
    props = nextProps;
    window.clearTimeout(syncTimer);
    syncTimer = window.setTimeout(sync, 60);
    return React.createElement("div", { className: "ove-ph-dialog-host", ref });
  }

  // What each base of the oligo is doing, for the dialog's own Bases field.
  //
  // That field used to colour itself by comparing the bases to the template
  // position by position, which is right only while the two are in step: one
  // bulge and every base after it reddens, so the field called a good primer
  // broken while the panel underneath it called the same primer fine. This
  // answers from the same hybridisation walk the panel draws, so the two
  // agree by construction.
  //
  // Called on every render of the field, so the answer is memoised on its
  // inputs — scanning a plasmid for one keystroke is work enough once.
  let lastStates = null;
  function baseStates(q) {
    const H = window.ovePrimerHybridization;
    const bases = String((q && q.bases) || "").toUpperCase();
    const seq = (q && q.sequence) || "";
    if (!H || !bases || !seq) return null;
    const key = `${bases}|${seq.length}|${q.start}|${q.end}|${q.forward}|${q.isCircular}`;
    if (lastStates && lastStates.key === key) return lastStates.states;

    const found = H.findSites(seq, bases, { isCircular: !!q.isCircular });
    if (!found.sites.length) {
      // nothing to say that the plain compare would not say better
      lastStates = { key, states: null };
      return null;
    }
    // the site the annotation is actually on, where the primer binds in more
    // than one place: the field is describing this primer, not the best one
    const here =
      found.sites.find((s) => s.start === q.start && s.end === q.end) || found.sites[0];
    const states = H.alignment(here, bases, seq).map((r) => r.state);
    lastStates = { key, states };
    return states;
  }
  window.ovePrimerBaseStates = baseStates;

  // isNewEmptyRange and startingBases are exposed for the unit tests.
  window.ovePrimerDialog = {
    baseStates,
    render,
    ref,
    isNewEmptyRange,
    startingBases,
    _setProps: (p) => {
      props = p;
    },
  };
})();
