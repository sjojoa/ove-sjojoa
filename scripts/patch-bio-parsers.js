// The main process parses sequence files with the npm `bio-parsers` package
// (main.js, src/main_utils/parseSequence.js). The renderer gets its own copy
// inside the editor bundle, which is built from our fork and already carries
// these fixes -- this patches the main process's copy to match.
//
// The ~57 patches that used to rewrite the open-vector-editor bundle are gone:
// they are source edits in the fork now, and scripts/build-ove.sh builds it.
const fs = require("fs");
const path = require("path");

const ab1Path = path.join(__dirname, "..", "node_modules", "bio-parsers", "lib", "parsers", "ab1ToJson.js");
const ab1Patches = [
  {
    name: "ab1 files that carry PLOC tag 1 instead of tag 2",
    from: `      if (currTagName == inTag.tagName && tagNum === inTag.tagNum) {`,
    to: `      var tagNumMatches = tagNum === inTag.tagNum || (inTag.alsoTagNum !== undefined && tagNum === inTag.alsoTagNum && output === undefined);

      if (currTagName == inTag.tagName && tagNumMatches) {`,
  },
  {
    name: "ab1 peak locations accept either tag number",
    from: `  peakLocations: {
    tagName: "PLOC",
    tagNum: 2,`,
    to: `  peakLocations: {
    tagName: "PLOC",
    tagNum: 2,
    alsoTagNum: 1,`,
  },
];

// Patches are applied to a pristine copy kept beside the file, never to the
// file itself: editing a patch's replacement text after it had already been
// applied used to insert it a second time, because the old text still matched.
// Patches are applied to a pristine copy kept beside the file, never to the
// file itself: editing a patch's replacement text after it had already been
// applied used to insert it a second time, because the old text still matched.
function applyPatches(file, list, label) {
  if (!fs.existsSync(file)) {
    console.warn(`[patch-bio-parsers] ${file} not found, skipping ${label}`);
    return;
  }
  const pristine = `${file}.orig`;
  if (!fs.existsSync(pristine)) fs.copyFileSync(file, pristine);
  let text = fs.readFileSync(pristine, "utf8");
  for (const { name, from, to } of list) {
    if (text.includes(from)) {
      text = text.split(from).join(to);
      console.log(`[patch-bio-parsers] applied: ${name}`);
    } else {
      console.warn(`[patch-bio-parsers] target not found, skipped: ${name}`);
    }
  }
  fs.writeFileSync(file, text);
}

applyPatches(ab1Path, ab1Patches, "bio-parsers");
