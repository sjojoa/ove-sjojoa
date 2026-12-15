// Add a sequence that is already open in a tab to an alignment.
//
// The Create New Alignment dialog only took sequences from a file picker or
// from pasted text, so aligning against something built in the Cloning tools,
// or a read being worked on in another tab, meant saving it to disk first just
// to hand it straight back. A sequence made by the Cloning tools exists only in
// its tab until it is saved, so that was a real detour.
//
// The picker below is injected into the dialog (see scripts/patch-ove.js) and
// pushes the tab's sequence into Sequences To Align exactly as an upload does,
// which also makes it selectable as the template, since the template is just a
// row in that list.
//
// Everything above `picker` is DOM-free so it can be tested in Node
// (test/openTabs.test.js).
(function (root) {
  // The dialog mutates the sequences it is given when auto-trimming, so a tab
  // hands it a copy and never its live sequenceData.
  function entryFor(doc, sequenceOf) {
    const sd = sequenceOf(doc);
    if (!sd || !sd.sequence) return null;
    const entry = Object.assign({}, sd, {
      name: sd.name || doc.name || "Untitled Sequence",
      fromOpenTab: true,
    });
    if (sd.chromatogramData) entry.chromatogramData = Object.assign({}, sd.chromatogramData);
    return entry;
  }

  // One row per open tab that actually has bases in it.
  function list(docs, sequenceOf) {
    return (docs || [])
      .map((doc) => {
        const entry = entryFor(doc, sequenceOf);
        if (!entry) return null;
        return {
          id: doc.id,
          name: entry.name,
          length: entry.sequence.length,
          saved: !!doc.filePath,
          entry,
        };
      })
      .filter(Boolean);
  }

  // Matching on name is what the Sequences To Align list itself shows, so this
  // greys out exactly the rows the user can see are already there.
  function alreadyAdded(added, name) {
    return (added || []).some((seq) => seq && seq.name === name);
  }

  // ------------------------------------------------------------------- view
  function picker(React, onAdd, added) {
    const tabs = list(
      (root.oveTabs && root.oveTabs.docs) || [],
      (doc) => root.oveUnsaved && root.oveUnsaved.sequenceOf(doc)
    );
    if (!tabs.length) return null;
    const h = React.createElement;
    return h(
      "div",
      { className: "ove-align-open-tabs", style: { marginTop: 15 } },
      h("h6", null, "Or add a sequence that is already open"),
      tabs.map((tab) => {
        const done = alreadyAdded(added, tab.name);
        return h(
          "div",
          { key: tab.id, className: "ove-align-open-tab" },
          h("span", { className: "ove-align-open-tab-name" }, tab.name),
          h(
            "span",
            { className: "ove-align-open-tab-size" },
            ` (${tab.length} bps${tab.saved ? "" : ", unsaved"})`
          ),
          h(
            "button",
            {
              type: "button",
              className: "bp3-button bp3-small ove-align-open-tab-add",
              disabled: done,
              onClick: (e) => {
                e.preventDefault();
                onAdd(tab.entry);
              },
            },
            done ? "Added" : "Add"
          )
        );
      })
    );
  }

  const api = { entryFor, list, alreadyAdded, picker };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof root !== "undefined" && root.document) root.oveAlignOpenTabs = api;
})(typeof window !== "undefined" ? window : undefined);
