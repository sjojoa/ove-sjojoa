// The name a new annotation arrives with (#62).
//
// A blank Name field with "required" under it stops you on the way to the
// thing you opened the dialog for. Primers get the next free Primer#, the
// same rule the assembly designer uses, so the common case is one less field
// to fill and the name is still yours to overwrite.
(function (root, factory) {
  const req = typeof require === "function" && typeof module !== "undefined";
  const api = factory(req ? require("../cloning/assemblyPieces") : root.oveAssemblyPieces);
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof root !== "undefined" && root.document) {
    root.oveDefaultNames = api;
    root.oveDefaultAnnotationName = api.nameFor;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (pieces) {
  // Only primers for now: a feature's name carries meaning a counter cannot
  // guess, and "Feature3" would be worse than an empty field.
  function nameFor(type, seqData) {
    if (type !== "primer") return null;
    const p = pieces || (typeof window !== "undefined" && window.oveAssemblyPieces);
    if (!p || typeof p.nextPrimerName !== "function") return null;
    try {
      return p.nextPrimerName(seqData || {});
    } catch (e) {
      return null;
    }
  }
  return { nameFor };
});
