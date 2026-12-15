/* eslint-disable no-console*/
// Modules to control application life and create native browser window
const { app, BrowserWindow, ipcMain, dialog, Menu, screen } = require("electron");
const path = require("path");
const bioParsers = require("bio-parsers");
const fs = require("fs");
const createMenu = require("./src/main_utils/menu");
const windowStateKeeper = require("electron-window-state");

let isAppReady = false;
let isMacOpenTriggered = false;
// Keep a global reference of the window object, if you don't, the window will
// be closed automatically when the JavaScript object is garbage collected.
const windows = [];
// The windows closed during this run, most recent first, for
// File > Reopen Last Closed Window (#7). In memory only: it is about undoing a
// misclick in the session you are in. Declared up here because the menu is
// built while this file is still being evaluated.
const closedWindows = [];
const REOPEN_DEPTH = 10;
const recentFiles = require("./src/main_utils/recentFiles");
const session = require("./src/main_utils/session");
const history = require("./src/main_utils/history.js");
const os = require("os");
const taggedText = require("./src/features/taggedText");
const pastedBases = require("./src/features/pastedBases");
const sequenceFileFilters = require("./src/main_utils/sequenceFileFilters");
const { anyToJson, readTagged } = require("./src/main_utils/parseSequence");

// Colours for the tagged-text exporter: a feature's colour is only worth
// writing out when it is not simply the colour its type already gets.
const featureTypeColor = (type) => {
  try {
    return (require("@teselagen/sequence-utils").getFeatureToColorMap({
      includeHidden: true,
    }) || {})[type];
  } catch (e) {
    return undefined;
  }
};

const rebuildMenu = () => {
  createMenu({
    windows,
    createWindow,
    getSeqJsonFromPath,
    openPath,
    reopenLastClosedWindow: () => reopenLastClosedWindow(),
    canReopenClosedWindow: () => canReopenClosedWindow(),
    askWindowForHistory: (opts) => askWindowForHistory(opts),
  });
  // The editor window has its own File menu, built in the renderer, which
  // carries the same items (#21). It cannot wait on IPC while rendering, so
  // the state those items need is pushed to it here -- the one place that
  // already runs whenever the recent list or the closed-window stack changes.
  pushMenuState();
};

function menuState() {
  return {
    recent: recentFiles.list(),
    canReopenClosedWindow: canReopenClosedWindow(),
  };
}

function pushMenuState() {
  const state = menuState();
  BrowserWindow.getAllWindows().forEach((w) => {
    if (!w.isDestroyed() && w.__oveReady) w.webContents.send("ove_menuState", state);
  });
}

// Open a file by path: used by File > Open, File > Open Recent and the Dock's
// recent documents. Records it in the recent list and refreshes the menu.
// Opens are queued: several files arriving at once (a multi-select in the Open
// dialog, or dropping files on the Dock icon) used to race, each finding no
// window yet and creating its own. Queuing means the first makes the window and
// the rest become tabs in it.
let openQueue = Promise.resolve();
function openPath(filePath, preferWindow) {
  openQueue = openQueue
    .then(() => openPathNow(filePath, preferWindow))
    .catch((e) => console.error(e));
  return openQueue;
}

async function openPathNow(filePath, preferWindow) {
  try {
    const initialSeqJson = await getSeqJsonFromPath(filePath);
    if (!initialSeqJson || !initialSeqJson.sequence) {
      throw new Error("no sequence could be read from this file");
    }
    await openInTabOrWindow({ seqJson: initialSeqJson, filePath, preferWindow });
    noteRecentFile(filePath);
  } catch (error) {
    console.error(`could not open ${filePath}:`, error);
    recentFiles.remove(filePath);
    rebuildMenu();
    dialog.showMessageBox({
      type: "warning",
      message: "Could not open this file",
      detail: `${filePath}\n\n${error.message}`,
    });
  }
}

// Add to the recent list and redraw the menu only when the order actually changed.
function noteRecentFile(filePath) {
  if (recentFiles.add(filePath)) rebuildMenu();
}

// Prefer adding a tab to the window the user is in; fall back to a new window.
async function openInTabOrWindow({ seqJson, filePath, preferWindow }) {
  const target =
    preferWindow ||
    BrowserWindow.getFocusedWindow() ||
    BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && !w.isMinimized());
  if (target) {
    sendTab(target, { seqJson, filePath });
    target.show();
    return target;
  }
  await createWindow({ initialSeqJson: seqJson, filePath });
  return null;
}

// A freshly created window cannot receive "add tab" until its page has loaded
// and registered the listener, so hold messages until it says it is ready.
function sendTab(win, payload) {
  if (!win || win.isDestroyed()) return;
  // Kept so a reloaded page can be given its tabs back: the page no longer
  // carries its sequence in its own URL, so without this a reload leaves an
  // empty window and the file it was showing simply gone.
  (win.__oveSentTabs = win.__oveSentTabs || []).push(payload);
  if (win.__oveReady) win.webContents.send("ove_addTab", payload);
  else (win.__ovePendingTabs = win.__ovePendingTabs || []).push(payload);
}

ipcMain.handle("ove_rendererReady", (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return;
  const reloaded = win.__oveReady; // ready twice means the page was reloaded
  win.__oveReady = true;
  const queued = win.__ovePendingTabs || [];
  win.__ovePendingTabs = [];
  // A reload wipes the renderer's tabs; send back what this window was given.
  // Edits made since are gone either way -- they only ever lived in the page
  // -- but the files it was showing come back rather than vanishing.
  const toSend = queued.length || !reloaded ? queued : win.__oveSentTabs || [];
  toSend.forEach((payload) => win.webContents.send("ove_addTab", payload));
  const messages = win.__ovePendingMessages || [];
  win.__ovePendingMessages = [];
  messages.forEach(({ channel, payload }) => win.webContents.send(channel, payload));
  win.webContents.send("ove_menuState", menuState());
});

const pointInBounds = (b, x, y) =>
  x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;

rebuildMenu();

async function getSeqJsonFromPath(_filePath) {
  const filePath = _filePath;
  if (!filePath || filePath === ".") return;
  const data = fs.readFileSync(path.resolve(filePath));
  //open, read, handle file
  if (!data) return;
  const fileName = filePath.replace(/^.*[\\/]/, "");
  try {
    const tagged = readTagged(taggedText, data.toString("utf8"), fileName.replace(/\.[^.]*$/, ""));
    if (tagged) {
      if (tagged.warnings.length) tagged.sequenceData.__taggedWarnings = tagged.warnings;
      return tagged.sequenceData;
    }
    const res = await anyToJson(data, fileName);
    // The parser says why it refused a file ("Wrong format for a SnapGene
    // file", "Import Error: Invalid File"); dropping that leaves the user with
    // nothing but "could not open this file".
    if (!res[0] || !res[0].parsedSequence) {
      throw new Error((res[0] && res[0].messages || []).join("; ") || "no sequence in this file");
    }
    // The saved-version history rides along in a comment; the editor must
    // never see it (#6).
    return history.strip(res[0].parsedSequence);
  } catch (error) {
    console.error(`error:`, error);
    throw error;
  }
}

function waitTillAppReady() {
  return new Promise((resolve) => {
    const waitTillReadyInterval = setInterval(() => {
      if (isAppReady) {
        resolve();
        clearInterval(waitTillReadyInterval);
      }
    }, 100);
  });
}

async function createWindow({ initialSeqJson, filePath, position } = {}) {
  await waitTillAppReady();
  //if no windowVars are passed then we should
  // Create the browser window.

  if (filePath) {
    let alreadyOpen = false;
    windows.forEach((w) => {
      if (w.__filePath === filePath) {
        w.bw.show();
        alreadyOpen = true;
      }
    });
    if (alreadyOpen) {
      return;
    }
  }
  // Sized to the screen it opens on, not a fixed 1000x800: the Add/Edit
  // Primer dialog alone is ~900px tall once the hybridisation view is in it,
  // and a window shorter than its own dialogs makes them scroll from the
  // first moment. electron-window-state still remembers whatever size the
  // window is left at, so this only sets where a new one starts.
  const { workAreaSize } = screen.getPrimaryDisplay();
  const mainWindowState = windowStateKeeper({
    defaultWidth: Math.min(1600, Math.max(1000, workAreaSize.width - 40)),
    defaultHeight: Math.min(1100, Math.max(800, workAreaSize.height - 40)),
  });
  // a tab torn off with the mouse opens where it was dropped
  const origin = position || { x: mainWindowState.x, y: mainWindowState.y };

  let newWindow = new BrowserWindow({
    x: origin.x,
    y: origin.y,
    width: mainWindowState.width,
    height: mainWindowState.height,
    show: false,
    webPreferences: {
      contextIsolation: true,
      // nodeIntegration: true, //we don't want to enable this because it is a security risk and slows down the app
      preload: path.join(__dirname, "src/preload.js"),
    },
  });

  newWindow.once("ready-to-show", () => {
    newWindow.show();
  });

  // Let us register listeners on the window, so we can update the state
  // automatically (the listeners will be removed when the window is closed)
  // and restore the maximized or full screen state
  mainWindowState.manage(newWindow);

  windows.push({
    bw: newWindow,
    //set a __filePath property so we can reference this if a user tries to open the same file multiple times
    __filePath: filePath,
  });
  // The sequence used to travel in the page's own URL, as JSON. That meant
  // escaping and re-parsing every base twice, and a large enough sequence
  // would have run into the browser's limit on how long a URL can be. It goes
  // the way every other tab already goes instead -- a message, queued until
  // the page says it is ready -- and the query only says that one is coming,
  // so the window does not open an empty scratch tab beside it.
  newWindow.loadFile("index.html", {
    query: initialSeqJson ? { pending: "1" } : {},
  });
  if (initialSeqJson) sendTab(newWindow, { seqJson: initialSeqJson, filePath });

  // Open the DevTools.
  // newWindow.webContents.openDevTools()

  // Unsaved changes (#8): hold the close while the renderer asks about each
  // dirty tab. __forceClose is set once that has happened (or by the renderer
  // closing its own last tab), so the second close goes straight through.
  newWindow.on("close", function (event) {
    if (newWindow.__forceClose) return;
    event.preventDefault();
    const bw = newWindow;
    askRendererToClose(bw).then((ok) => {
      if (!ok || bw.isDestroyed()) return;
      bw.__forceClose = true;
      bw.close();
    });
  });

  // Emitted when the window is closed.
  const closingWindow = newWindow;
  newWindow.on("closed", function () {
    // Dereference the window object, usually you would store windows
    // in an array if your app supports multi windows, this is the time
    // when you should delete the corresponding element.
    let indexToSplice;
    windows.forEach((w, i) => {
      if (w.bw === newWindow) {
        indexToSplice = i;
      }
    });
    windows.splice(indexToSplice, 1);
    const snapshot = closingWindow.__session;
    rememberClosedWindow(snapshot);
    // Closing the last window is the end of a session as far as restoring goes.
    // On macOS the app lives on with no windows, so waiting for the quit would
    // mean saving nothing. A window closed while others remain is not the end
    // of anything, and a quit writes the whole set itself.
    // An emptied window saves an empty session rather than leaving the old one
    // in place: closing every tab and quitting means starting clean next time.
    if (!quitting && !windows.length && snapshot) session.save(snapshot.paths.length ? [snapshot] : []);
    newWindow = null;
  });

  return newWindow;
}

// ------------------------------------------- reopen what was open (#7)
//
// One window per saved window, its tabs in the order they were in. The first
// path makes the window (a window created empty would leave a stray Untitled
// tab beside the restored ones); the rest are sent to that same window, which
// queues them until its page is ready.
async function openWindowWithPaths({ paths, activePath }) {
  let target = null;
  for (const filePath of paths) {
    // eslint-disable-next-line no-await-in-loop
    const seqJson = await getSeqJsonFromPath(filePath).catch(() => null);
    // a file that has become unreadable since last time is skipped, quietly
    if (!seqJson || !seqJson.sequence) continue;
    if (target) {
      sendTab(target, { seqJson, filePath });
    } else {
      // eslint-disable-next-line no-await-in-loop
      target = await createWindow({ initialSeqJson: seqJson, filePath });
    }
    noteRecentFile(filePath);
  }
  if (target && activePath && activePath !== paths[0]) {
    sendWhenReady(target, "ove_activateTab", { filePath: activePath });
  }
  if (target) target.__sessionPaths = paths;
  return target;
}

// Launch. A file named on the command line (or double-clicked) is added to
// last session's windows rather than replacing them (#7) -- opening one
// sequence is not a request to throw away the four you had. If it is already
// one of the restored tabs, that tab is brought to the front instead of being
// opened a second time. With nothing to restore -- a first run, or a session
// that ended with every tab closed -- a named file is all there is.
async function startUp(startupPaths) {
  const lastSession = session.restore();
  let lastWindow = null;
  const restored = new Map();

  for (const snapshot of lastSession) {
    // eslint-disable-next-line no-await-in-loop
    const win = await openWindowWithPaths(snapshot).catch((e) => {
      console.error(e);
      return null;
    });
    if (!win) continue;
    lastWindow = win;
    snapshot.paths.forEach((p) => restored.set(p, win));
  }

  // The file the user actually asked for is the one to be looking at, so it
  // wins over the tab that was in front last time.
  let bringForward = null;
  for (const given of startupPaths) {
    const resolved = path.resolve(given);
    const already = restored.get(resolved);
    if (already && !already.isDestroyed()) {
      already.show();
      already.focus();
      bringForward = { win: already, filePath: resolved };
      continue;
    }
    const into = lastWindow && !lastWindow.isDestroyed() ? lastWindow : undefined;
    // eslint-disable-next-line no-await-in-loop
    await openPathNow(given, into);
    if (into) bringForward = { win: into, filePath: resolved };
  }
  if (bringForward) {
    sendWhenReady(bringForward.win, "ove_activateTab", { filePath: bringForward.filePath });
  }

  // Every file unreadable and nothing restored would leave no window at all,
  // which looks like a failed launch.
  if (!windows.length) await createWindow({});
}

// Like sendTab, but for any message a freshly created window cannot receive
// until its page has registered its listeners.
function sendWhenReady(win, channel, payload) {
  if (!win || win.isDestroyed()) return;
  if (win.__oveReady) win.webContents.send(channel, payload);
  else (win.__ovePendingMessages = win.__ovePendingMessages || []).push({ channel, payload });
}

function rememberClosedWindow(snapshot) {
  if (!snapshot || !snapshot.paths || !snapshot.paths.length) return;
  closedWindows.unshift(snapshot);
  closedWindows.length = Math.min(closedWindows.length, REOPEN_DEPTH);
  rebuildMenu();
}

function reopenLastClosedWindow() {
  const snapshot = closedWindows.shift();
  if (!snapshot) return;
  rebuildMenu();
  openWindowWithPaths(snapshot);
}

function canReopenClosedWindow() {
  return closedWindows.length > 0;
}

app.on("open-file", async (event, path) => {
  isMacOpenTriggered = true;
  //mac only
  event.preventDefault();
  console.log(`open-file`)
  try {
    console.log("trying to open gb file");
    openPath(path); // queued, so several files at once land as tabs
  } catch (e) {
    console.error(`e73562891230:`, e);
  }
});

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.on("ready", async () => {
  console.info(`App Starting Up`);
  // No auto-update: this fork publishes no update feed, and the updater threw
  // an unhandled rejection on every launch looking for one.
  isAppReady = true;
  if (!windows.length && !isMacOpenTriggered) {
    // Files to open are argv[1..] in a packaged app but argv[2..] under
    // `electron .`, so take every argument that is an actual file. They go
    // through the same queue as any other open, so they become tabs in one
    // window rather than a window each. (This was `filePath: path` -- the node
    // path module, not a file path.)
    const startupPaths = process.argv
      .slice(1)
      .filter((a) => a && a !== "." && !a.startsWith("-") && fs.existsSync(a) && fs.statSync(a).isFile());
    // Queued like any other open, so last session's windows come back in order
    // rather than racing each other for focus.
    openQueue = openQueue.then(() => startUp(startupPaths)).catch((e) => console.error(e));
  }
});

// Cmd+Q, the Quit menu item, and a logout: same guard, every window in turn.
// The quit is vetoed outright while the dialogs are up, because Electron tears
// windows down the moment before-quit returns.
let quitConfirmed = false;
// set once the session file has been written for a quit, so the individual
// window closes that follow do not overwrite it with just the last one
let quitting = false;
app.on("before-quit", (event) => {
  if (quitConfirmed) return;
  const open = windows.filter((w) => w.bw && !w.bw.isDestroyed());
  if (!open.length) return;
  event.preventDefault();
  (async () => {
    for (const w of open) {
      if (w.bw.isDestroyed()) continue;
      w.bw.focus();
      // eslint-disable-next-line no-await-in-loop
      const ok = await askRendererToClose(w.bw);
      if (!ok) return; // Cancel anywhere cancels the whole quit
    }
    quitConfirmed = true;
    // Everything still open at the moment of the quit is what comes back (#7),
    // in window order. The per-window snapshots arrived with the answers above,
    // so this is what each window held before anything was torn down.
    quitting = true;
    const snapshots = open.map((w) => w.bw.__session).filter((snap) => snap && snap.paths && snap.paths.length);
    if (snapshots.length) session.save(snapshots);
    open.forEach((w) => {
      if (!w.bw.isDestroyed()) w.bw.__forceClose = true;
    });
    app.quit();
  })();
});

// Quit when all windows are closed.
app.on("window-all-closed", function () {
  // On macOS it is common for applications and their menu bar
  // to stay active until the user quits explicitly with Cmd + Q
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", function () {
  // On macOS it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  if (!windows.length) {
    console.log(`onActivate`);
    createWindow();
  }
});

// writeFileSync truncates first: a crash or a full disk between the truncate
// and the write leaves the only copy of a plasmid empty. Write beside it and
// rename, which is atomic on the same disk. Used by saving and by trimming
// the history, both of which rewrite a file the user cannot get back.
function writeFileAtomic(filePath, contents) {
  const tmpPath = `${filePath}.ove-tmp`;
  try {
    fs.writeFileSync(tmpPath, contents);
    fs.renameSync(tmpPath, filePath);
  } catch (e) {
    try {
      fs.unlinkSync(tmpPath);
    } catch (e2) {
      /* nothing to clean up */
    }
    throw e;
  }
}

/*  SAVED-VERSION HISTORY (#6)  */

// The history lives in the file, so the file on disk is the only state there
// is: read what is there now, add what we are about to write, hand it back to
// be written with it. Nothing is cached between saves, so two windows editing
// the same file cannot disagree about the history.
function readHistoryFile(filePath) {
  try {
    if (path.extname(filePath) !== ".gb") return null;
    const raw = fs.readFileSync(path.resolve(filePath), "utf8");
    return bioParsers.genbankToJson(raw);
  } catch (e) {
    return null; // no file yet, or not readable: start a fresh history
  }
}

async function historyOf(filePath) {
  const parsed = await readHistoryFile(filePath);
  if (!parsed || !parsed[0] || !parsed[0].parsedSequence) return [];
  return history.read(parsed[0].parsedSequence);
}

// Rewrites the file with the history it already has, changed by `change`.
// Used by trimming and clearing, which must not touch the sequence itself.
async function rewriteHistory(filePath, change) {
  const parsed = await readHistoryFile(filePath);
  if (!parsed || !parsed[0] || !parsed[0].parsedSequence) return false;
  const sequenceData = parsed[0].parsedSequence;
  const next = change(history.read(sequenceData));
  writeFileAtomic(filePath, bioParsers.jsonToGenbank(history.write(sequenceData, next)));
  return true;
}

// Saving is synchronous further down, and bio-parsers' genbank reader is not,
// so the history for the file being saved is read ahead of the write and kept
// just long enough to be used by it.
const pendingHistory = new Map();

function withHistory(filePath, sequenceDataToSave) {
  const entries = pendingHistory.get(filePath) || [];
  pendingHistory.delete(filePath);
  return history.write(
    sequenceDataToSave,
    history.add(entries, sequenceDataToSave, { by: os.userInfo().username })
  );
}

// Which file the history belongs to is whichever tab is in front, and only
// the renderer knows that, so the menu item is a question rather than an
// order: the window answers by calling ove_historyTrim with its own path.
function askWindowForHistory(opts) {
  const bw = BrowserWindow.getFocusedWindow() || (windows[0] && windows[0].bw);
  if (bw) bw.webContents.send("ove_menuHistory", opts);
}

ipcMain.handle("ove_historyTrim", async (event, { filePath, keep } = {}) => {
  if (!filePath) return { ok: false, reason: "This tab has not been saved to a file yet." };
  if (path.extname(filePath) !== ".gb") {
    return { ok: false, reason: "Only GenBank files carry a version history." };
  }
  const before = (await historyOf(filePath)).length;
  if (!before) return { ok: false, reason: "This file has no saved version history." };
  const browserWindow = BrowserWindow.fromWebContents(event.sender);
  const losing = Math.max(0, before - (keep || 0));
  const { response } = await dialog.showMessageBox(browserWindow, {
    type: "warning",
    buttons: [keep ? `Trim to ${keep}` : "Delete all", "Cancel"],
    defaultId: 1,
    cancelId: 1,
    message: keep
      ? `Discard ${losing} of ${before} saved versions?`
      : `Delete all ${before} saved versions?`,
    detail:
      `${path.basename(filePath)} keeps its version history inside the file itself, so this ` +
      `makes the file smaller and cannot be undone. The sequence in front of you is not ` +
      `touched${keep ? ", and the most recent versions are kept" : ""}.`,
  });
  if (response !== 0) return { ok: false, cancelled: true };
  await rewriteHistory(filePath, (entries) => history.trim(entries, keep || 0));
  const after = (await historyOf(filePath)).length;
  return { ok: true, before, after };
});

ipcMain.handle("ove_historyList", async (event, { filePath } = {}) => {
  if (!filePath) return [];
  return history.list(await historyOf(filePath));
});

ipcMain.handle("ove_historyAt", async (event, { filePath, versionId } = {}) => {
  if (!filePath) return null;
  return history.dataAt(await historyOf(filePath), versionId);
});

/*  HANDLE THE API CALLS FROM THE RENDERER PROCESS  */

ipcMain.handle(
  "ove_saveFile",
  async (event, { sequenceDataToSave, filePath, previousFilePath }) => {
    const browserWindow = BrowserWindow.fromWebContents(event.sender);

    const ext = path.extname(filePath);
    // GenBank is the only format with somewhere to keep it (#6). Save As
    // writes a new file with no history of its own, so the history follows
    // the sequence from the file it came from: a construct renamed on its way
    // to v2 keeps its lineage rather than starting over.
    if (ext === ".gb" || ext === "") {
      let entries = await historyOf(filePath);
      if (!entries.length && previousFilePath && previousFilePath !== filePath) {
        entries = await historyOf(previousFilePath);
      }
      pendingHistory.set(filePath, entries);
    }

    let formattedSeqString;
    if (ext === ".fasta") {
      formattedSeqString = bioParsers.jsonToFasta(sequenceDataToSave);
    } else if (ext === ".bed") {
      formattedSeqString = bioParsers.jsonToBed(sequenceDataToSave);
    } else if (ext === ".json") {
      formattedSeqString = JSON.stringify(sequenceDataToSave, null, 2);
    } else if (ext === ".txt") {
      const rendered = taggedText.renderTagged(sequenceDataToSave, {
        attrs: "minimal",
        typeColor: featureTypeColor,
      });
      formattedSeqString = rendered.text;
      if (rendered.warnings.length) {
        browserWindow &&
          browserWindow.webContents.send("ove_warn", {
            title: "Exported as tagged text",
            messages: rendered.warnings,
          });
      }
    } else {
      formattedSeqString = bioParsers.jsonToGenbank(withHistory(filePath, sequenceDataToSave));
    }
    writeFileAtomic(filePath, formattedSeqString);
    noteRecentFile(filePath);
    // Save and Save As both retarget the tab, so the window's record of which
    // file it is showing follows either way.
    windows.forEach((w) => {
      if (w.bw === browserWindow) {
        //update the __filePath prop we're saving on the window to prevent opening the same file twice
        w.__filePath = filePath;
      }
    });
  }
);

// Cloning menu: open a newly built construct / product in its own window
ipcMain.handle("ove_openSequenceInNewWindow", (event, initialSeqJson) => {
  // now opens as a tab in the window that asked for it
  openInTabOrWindow({
    seqJson: initialSeqJson,
    preferWindow: BrowserWindow.fromWebContents(event.sender),
  });
});

// A tab was dragged out of its strip and released. If it landed on another
// window, move it there; otherwise open a new window where it was dropped.
ipcMain.handle("ove_tabDropped", (event, { screenX, screenY, payload, isOnlyTab }) => {
  const source = BrowserWindow.fromWebContents(event.sender);
  const target = BrowserWindow.getAllWindows().find(
    (w) =>
      w !== source &&
      !w.isDestroyed() &&
      !w.isMinimized() &&
      pointInBounds(w.getBounds(), screenX, screenY)
  );
  if (target) {
    sendTab(target, payload);
    target.focus();
    return { accepted: true, movedTo: "window" };
  }
  // dropping the only tab of a window onto empty space would just recreate
  // the same window, so leave it where it is
  if (isOnlyTab) return { accepted: false };
  createWindow({
    initialSeqJson: payload.seqJson,
    filePath: payload.filePath,
    position: { x: Math.round(screenX - 180), y: Math.round(screenY - 24) },
  });
  return { accepted: true, movedTo: "new" };
});

ipcMain.handle("ove_closeThisWindow", (event) => {
  const w = BrowserWindow.fromWebContents(event.sender);
  // the renderer only sends this once its last tab has been closed, which
  // means the unsaved-changes guard has already run for every tab in it
  if (w && !w.isDestroyed()) {
    // It closed because the user emptied it, so there is nothing to reopen it
    // with (#7). Recording that explicitly matters: without it the window
    // would close having said nothing about itself, and last session's tabs
    // would come back even though the user had deliberately closed them all.
    w.__session = { paths: [], activePath: undefined };
    w.__forceClose = true;
    w.close();
  }
});

// ------------------------------------------- unsaved changes on close (#8)
//
// A window's close button and Cmd+Q are main-process events, and the dirty
// flag lives in the renderer, so main vetoes its own close and asks. The
// renderer walks its tabs, puts up one dialog at a time, and answers once.
const pendingCloses = new Map();
let closeToken = 0;

function askRendererToClose(bw) {
  if (!bw || bw.isDestroyed() || !bw.webContents || bw.webContents.isDestroyed()) {
    return Promise.resolve(true);
  }
  const token = `close${++closeToken}`;
  return new Promise((resolve) => {
    pendingCloses.set(token, resolve);
    bw.webContents.send("ove_requestClose", { token });
    // A renderer that never answers must not wedge the app shut. Two minutes
    // is far longer than any dialog and far shorter than "never".
    setTimeout(() => {
      if (pendingCloses.delete(token)) resolve(true);
    }, 120000);
  });
}

ipcMain.handle("ove_closeDecision", (event, { token, ok, session: snapshot }) => {
  const resolve = pendingCloses.get(token);
  if (!resolve) return;
  pendingCloses.delete(token);
  // the last thing this window knew about itself, for #7: kept on the window
  // so both the session file and Reopen Last Closed Window can use it
  const bw = BrowserWindow.fromWebContents(event.sender);
  if (bw && !bw.isDestroyed() && snapshot) bw.__session = snapshot;
  resolve(!!ok);
});

// Save / Save As / Cancel / Don't Save, asked by the main process so the same
// dialog appears whether the close started at a tab's x or at the window's.
// Save overwrites the file the tab came from; Save As asks where to put it,
// which is the way to rename it or move it somewhere else.
ipcMain.handle("ove_confirmClose", async (event, { name, hasFile }) => {
  const bw = BrowserWindow.fromWebContents(event.sender);
  const { response } = await dialog.showMessageBox(bw, {
    type: "warning",
    buttons: ["Save", "Save As\u2026", "Cancel", "Don't Save"],
    defaultId: 0,
    cancelId: 2,
    message: `Do you want to save the changes you made to "${name}"?`,
    detail: hasFile
      ? "Save overwrites the file this came from. Save As puts it somewhere else, under any name you like. Your changes will be lost if you don't save them."
      : "This sequence has never been saved to a file, so both Save and Save As will ask where to put it. It will be lost for good if you don't save it.",
  });
  return ["save", "saveAs", "cancel", "discard"][response] || "cancel";
});

// ------------------------- the editor window's own File menu (#21)
//
// The same actions as the system menu bar's File menu, reachable from inside
// the window. One implementation, two menus: these call straight into the
// functions the system menu already uses, so the two cannot drift apart.

ipcMain.handle("ove_menuNewFile", () => {
  createWindow({ initialSeqJson: undefined });
});

ipcMain.handle("ove_menuOpen", async (event) => {
  const { canceled, filePaths } = await dialog.showOpenDialog(
    BrowserWindow.fromWebContents(event.sender),
    {
      filters: [{ name: "Sequence Files", extensions: sequenceFileFilters.EXTENSIONS }],
      properties: ["openFile", "multiSelections"],
    }
  );
  if (canceled) return 0;
  filePaths.forEach((p) => openPath(p));
  return filePaths.length;
});

ipcMain.handle("ove_menuOpenPath", (event, filePath) => {
  if (typeof filePath === "string" && filePath) openPath(filePath);
});

ipcMain.handle("ove_menuReopenLastClosedWindow", () => {
  reopenLastClosedWindow();
});

ipcMain.handle("ove_menuClearRecent", () => {
  recentFiles.clear();
  rebuildMenu();
});

ipcMain.handle("ove_focusThisWindow", (event) => {
  const w = BrowserWindow.fromWebContents(event.sender);
  if (w && !w.isDestroyed()) w.focus();
});

// Right-clicking a tab: move it to any other open window.
ipcMain.handle("ove_tabContextMenu", (event, { docId, payload }) => {
  const source = BrowserWindow.fromWebContents(event.sender);
  const others = BrowserWindow.getAllWindows().filter(
    (w) => w !== source && !w.isDestroyed()
  );
  const template = [
    {
      label: "Move to New Window",
      click: () => {
        createWindow({ initialSeqJson: payload.seqJson, filePath: payload.filePath });
        source.webContents.send("ove_closeTab", { docId });
      },
    },
  ];
  if (others.length) {
    template.push({ type: "separator" });
    others.forEach((w, i) => {
      template.push({
        label: `Move to ${w.getTitle() || `Window ${i + 1}`}`,
        click: () => {
          sendTab(w, payload);
          w.focus();
          source.webContents.send("ove_closeTab", { docId });
        },
      });
    });
  }
  Menu.buildFromTemplate(template).popup({ window: source });
});

// Cloning menu: pick sequence files (inserts, gel samples) and parse them
ipcMain.handle("ove_pickSequenceFiles", async (event, { multi } = {}) => {
  const { canceled, filePaths } = await dialog.showOpenDialog(
    BrowserWindow.fromWebContents(event.sender),
    {
      title: "Choose sequence file" + (multi ? "s" : ""),
      properties: ["openFile", ...(multi ? ["multiSelections"] : [])],
      filters: sequenceFileFilters.filters,
    }
  );
  if (canceled) return [];
  const sequences = [];
  for (const filePath of filePaths) {
    const seq = await getSeqJsonFromPath(filePath);
    if (seq && seq.sequence) sequences.push(seq);
  }
  return sequences;
});

// Import dialog: parse text the user pasted, the same way a file would be
// parsed. Lives here because bio-parsers is a main-process dependency, and
// because then paste and open cannot disagree about a format.
ipcMain.handle("ove_parseSequenceText", async (event, { text, name } = {}) => {
  const raw = String(text || "");
  if (!raw.trim()) return { sequences: [], warnings: [], format: null };
  const fileName = name || "pasted";

  const tagged = readTagged(taggedText, raw, fileName);
  if (tagged) {
    return { sequences: [tagged.sequenceData], warnings: tagged.warnings, format: "tagged text" };
  }

  // Bare bases, which is most pastes. See src/features/pastedBases.js for why
  // this does not just go to bio-parsers like everything else.
  if (!pastedBases.isStructured(raw)) {
    const read = pastedBases.rawBases(raw);
    if (!read.ok) return { sequences: [], warnings: [read.reason], format: null };
    return {
      sequences: [
        {
          name: fileName,
          circular: false,
          sequence: read.sequence,
          features: [],
          primers: [],
          parts: [],
        },
      ],
      warnings: read.dropped
        ? [`dropped ${read.dropped} character(s) that are not bases`]
        : [],
      format: "raw bases",
    };
  }

  try {
    const results = await anyToJson(raw, fileName);
    const warnings = [];
    const sequences = [];
    let format = null;
    results.forEach((res) => {
      (res.messages || []).forEach((m) => {
        const parser = /Parsed using (.+?) Parser/i.exec(m);
        if (parser) format = parser[1];
        else warnings.push(m);
      });
      if (res.parsedSequence && res.parsedSequence.sequence) {
        sequences.push(res.parsedSequence);
      } else if (res.success === false) {
        warnings.push("could not parse that text as a sequence");
      }
    });
    return { sequences, warnings: Array.from(new Set(warnings)), format };
  } catch (error) {
    return { sequences: [], warnings: [error.message], format: null };
  }
});

// Import dialog: "Choose File..." takes the same path as File > Open, so an
// imported file arrives with its path (and lands in Open Recent) like any other.
ipcMain.handle("ove_openFilePicker", async (event) => {
  const { canceled, filePaths } = await dialog.showOpenDialog(
    BrowserWindow.fromWebContents(event.sender),
    {
      filters: sequenceFileFilters.filters,
      properties: ["openFile", "multiSelections"],
    }
  );
  if (canceled) return 0;
  filePaths.forEach((p) => openPath(p));
  return filePaths.length;
});

// Parts library (#48): read sequences for their features without opening them
// as tabs. A folder is walked, since pointing it at a sequences directory in
// one go is the whole point; the depth and count caps keep a stray home
// directory from turning this into a disk crawl.
const LIBRARY_FILE_CAP = 500;
async function collectSequencePaths(roots) {
  const exts = new Set([".gb", ".gbk", ".genbank", ".dna", ".fa", ".fasta", ".seq", ".ape"]);
  const out = [];
  const walk = async (dir, depth) => {
    if (out.length >= LIBRARY_FILE_CAP || depth > 6) return;
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch (error) {
      return;
    }
    for (const entry of entries) {
      if (out.length >= LIBRARY_FILE_CAP) return;
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full, depth + 1);
      else if (exts.has(path.extname(entry.name).toLowerCase())) out.push(full);
    }
  };
  for (const root of roots) {
    let stat;
    try {
      stat = await fs.promises.stat(root);
    } catch (error) {
      continue;
    }
    if (stat.isDirectory()) await walk(root, 0);
    else out.push(root);
  }
  return out;
}

ipcMain.handle("ove_readSequencesForLibrary", async (event) => {
  const { canceled, filePaths } = await dialog.showOpenDialog(
    BrowserWindow.fromWebContents(event.sender),
    {
      title: "Add files or folders to the parts library",
      buttonLabel: "Add to Library",
      properties: ["openFile", "openDirectory", "multiSelections"],
    }
  );
  if (canceled) return { canceled: true, sequences: [] };
  const paths = await collectSequencePaths(filePaths);
  const sequences = [];
  for (const filePath of paths) {
    try {
      const seqJson = await getSeqJsonFromPath(filePath);
      if (seqJson && seqJson.sequence) {
        // only what the library needs; whole parsed files would be a lot to post
        sequences.push({
          name: seqJson.name,
          sequence: seqJson.sequence,
          circular: seqJson.circular,
          features: seqJson.features,
        });
      }
    } catch (error) {
      // a file that will not parse is simply not in the library
    }
  }
  return { canceled: false, sequences, scanned: paths.length };
});

// ---------------------------------------------- the assembly designer window
// It is a real window, not a panel floating over the editor: you can put it
// behind the editor, move it to another screen, and it keeps its own state.
let assemblyWindow = null;
let assemblyPayload = null;
let assemblyOrigin = null;

ipcMain.handle("ove_openAssemblyWindow", async (event, payload) => {
  assemblyPayload = payload || { sources: [] };
  assemblyOrigin = BrowserWindow.fromWebContents(event.sender);
  if (assemblyWindow && !assemblyWindow.isDestroyed()) {
    // already open: hand it the current sequences and bring it forward
    assemblyWindow.webContents.send("ove_assemblySources", assemblyPayload);
    assemblyWindow.show();
    assemblyWindow.focus();
    return true;
  }
  const { workAreaSize } = screen.getPrimaryDisplay();
  assemblyWindow = new BrowserWindow({
    width: Math.min(1280, workAreaSize.width - 60),
    height: Math.min(900, workAreaSize.height - 60),
    show: false,
    title: "Gibson / HiFi Assembly",
    webPreferences: {
      contextIsolation: true,
      preload: path.join(__dirname, "src/preload.js"),
    },
  });
  assemblyWindow.loadFile("index.html", { query: { assembly: "1" } });
  assemblyWindow.once("ready-to-show", () => assemblyWindow.show());
  assemblyWindow.on("closed", () => {
    assemblyWindow = null;
  });
  return true;
});

// the designer asks for its sequences once its page is up
ipcMain.handle("ove_assemblyReady", () => assemblyPayload || { sources: [] });

// the finished construct goes back to the editor window it came from
ipcMain.handle("ove_assemblyProduct", async (event, seqJson) => {
  if (!seqJson || !seqJson.sequence) return false;
  const target =
    assemblyOrigin && !assemblyOrigin.isDestroyed() ? assemblyOrigin : undefined;
  await openInTabOrWindow({ seqJson, preferWindow: target });
  if (target) target.show();
  return true;
});

ipcMain.handle("ove_showSaveDialog", async (event, opts) => {
  // A "~/..." default path is not expanded by Electron -- it becomes a folder
  // literally named "~", relative to wherever the app was started -- so the
  // home-relative part is resolved here, where app.getPath exists.
  const o = { ...opts };
  if (typeof o.defaultPath === "string" && o.defaultPath.startsWith("~/")) {
    o.defaultPath = path.join(app.getPath("home"), o.defaultPath.slice(2));
  }
  return dialog.showSaveDialogSync(BrowserWindow.fromWebContents(event.sender), o);
});

/*  **************************************************  */
