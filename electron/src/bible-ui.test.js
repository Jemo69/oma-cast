// Headless smoke of the Windows UI scripts with a tiny DOM shim. It proves
// the Bible view actually renders its two panes and that Ctrl+O / Ctrl+E
// reach the advertised actions — the parts unit tests of core cannot see.
const test = require("node:test")
const assert = require("node:assert")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const vm = require("node:vm")
const Module = require("node:module")

function fakeEl(id) {
  const e = {
    id: id, children: [], childElementCount: 0, dataset: {}, textContent: "", value: "",
    scrollTop: 0, scrollHeight: 300, clientWidth: 750, clientHeight: 300,
    offsetLeft: 600, offsetWidth: 100, offsetHeight: 46,
    style: { setProperty: function() {}, removeProperty: function() {} },
    classList: { toggle: function() {}, add: function() {}, remove: function() {}, contains: function() { return false } },
    appendChild: function(c) { this.children.push(c); this.childElementCount = this.children.length; c.parentElement = this; return c },
    remove: function() {}, addEventListener: function() {}, removeEventListener: function() {},
    querySelector: function() { return null }, querySelectorAll: function() { return [] },
    getBoundingClientRect: function() { return { left: 0, top: 0, width: 750, height: 475 } },
    contains: function() { return false }, focus: function() {}, dispatchEvent: function() {}
  }
  Object.defineProperty(e, "innerHTML", {
    get: function() { return "" },
    set: function() { this.children = []; this.childElementCount = 0 }
  })
  return e
}

test("Bible Search renders two panes and wires its keyboard actions", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "oma-cast-bible-ui-"))
  const prev = { USERPROFILE: process.env.USERPROFILE, APPDATA: process.env.APPDATA, LOCALAPPDATA: process.env.LOCALAPPDATA }
  process.env.USERPROFILE = root
  process.env.APPDATA = path.join(root, "AppData", "Roaming")
  process.env.LOCALAPPDATA = path.join(root, "AppData", "Local")

  const sent = []
  const ipc = { on: function() {}, send: function(name) { sent.push(name) } }
  const electronStub = {
    ipcRenderer: ipc,
    clipboard: { writeText: function() {}, readText: function() { return "" } },
    shell: { openExternal: function() {}, openPath: function() {} }
  }
  const origLoad = Module._load
  Module._load = function(request, parent, isMain) {
    if (request === "electron") return electronStub
    return origLoad.apply(this, arguments)
  }

  function stub(rel, exports) {
    const file = require.resolve(rel)
    require.cache[file] = { id: file, filename: file, loaded: true, exports: exports, children: [], paths: [] }
  }
  const VERSE = {
    id: "bible:45010009", key: "45010009", version: "kjv", reference: "Romans 10:9",
    referenceShort: "Rom 10:9", verse: 9, snippet: "because, if thou shalt confess",
    text: "because, if thou shalt confess with thy mouth the Lord Jesus",
    source: "because, if thou shalt confess with thy mouth the Lord Jesus",
    corrected: false, copyright: "Public domain", abbreviation: "KJV"
  }
  stub("../src/apps.js", { createApps: function() { return { entries: [], loading: false, scanned: true, on: function() {}, refresh: function() {}, launch: function() {}, iconSource: function() { return Promise.resolve("") }, setTyping: function() {} } } })
  stub("../src/file-index.js", { createFileIndex: function() { return { entries: [], loading: false, ready: true, on: function() {}, start: function() {}, refreshIfStale: function() {} } } })
  stub("../src/processes.js", { createProcesses: function() { return { rows: [], loading: false, on: function() {}, refresh: function() {}, kill: function() { return { ok: true } } } } })
  stub("../src/bible-library.js", { createBibleLibrary: function() { return {
    revision: 0, on: function() {}, start: function() { return this }, dispose: function() {},
    versions: function() { return [{ id: "kjv", name: "King James Version", abbreviation: "KJV", label: "King James Version (KJV)", verseCount: 31102 }] },
    getVersion: function() { return { id: "kjv", name: "King James Version", abbreviation: "KJV", label: "King James Version (KJV)", verseCount: 31102 } },
    setVersion: function() { return this.getVersion() },
    search: function(q) { return q ? [VERSE] : [] }, getVerse: function() { return VERSE },
    importFile: function() { return { name: "Imported", verseCount: 2 } },
    correction: function() { return "" }, setCorrection: function() { return VERSE }, clearCorrection: function() {},
    bibleGatewayUrl: function(ref) { return "https://www.biblegateway.com/passage/?search=" + encodeURIComponent(ref) + "&version=KJV" },
    info: function() { return { versions: 1, active: "kjv", verses: 31102, corrections: 0 } }
  } } })

  const nodes = {}
  global.document = {
    documentElement: { style: { setProperty: function() {} } },
    getElementById: function(id) { return nodes[id] || (nodes[id] = fakeEl(id)) },
    createElement: function(name) { return fakeEl(name) },
    addEventListener: function() {}, hasFocus: function() { return true }, activeElement: null
  }
  global.window = {
    screen: { availWidth: 1920, availHeight: 1080 }, innerWidth: 1920, innerHeight: 1080,
    addEventListener: function() {}
  }
  global.requestAnimationFrame = function(cb) { cb() }
  global.Event = function() {}
  global.__dirname = path.join(__dirname, "..", "ui")
  global.require = require
  const realSetInterval = global.setInterval
  global.setInterval = function() { return 0 }

  try {
    ;["app.js", "form.js", "view.js", "keys.js"].forEach(function(name) {
      vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "ui", name), "utf8"), { filename: name })
    })
    // Open the view exactly as the backend's push does.
    // A real push keeps the root underneath; atRoot() must be false or a
    // "close" outcome clears the query as it does on the launcher root.
    W.stack = [
      { kind: "root", title: "oma-cast", query: "" },
      { kind: "bible", title: "Bible Search", version: "kjv", query: "" }
    ]
    W.query = "rom 10.9"
    rebuild(true)
    renderAll()
    assert.equal(el.bible.style.display, "flex", "the two-pane surface is visible")
    assert.equal(el.bibleList.children.length, 1, "one matched verse on the left")
    const detail = el.bibleText.textContent
    assert.match(detail, /confess with thy mouth/, "the verse text is on the right")
    assert.match(el.bibleRef.textContent, /Romans 10:9 \(KJV\)/)
    assert.equal(el.versionTitle.textContent, "King James Version (KJV)")

    // Ctrl+O reaches the advertised BibleGateway action.
    handleKey({ key: "o", ctrlKey: true, shiftKey: false, altKey: false, metaKey: false })
    assert.ok(sent.indexOf("dismiss") >= 0, "Ctrl+O closes the launcher after opening the URL")

    // Ctrl+E pushes the correction editor on the selected verse.
    handleKey({ key: "e", ctrlKey: true, shiftKey: false, altKey: false, metaKey: false })
    assert.equal(view().kind, "bible-edit")
    assert.equal(view().key, "45010009")
    assert.ok(el.bibleeditinput.value.indexOf("confess with thy mouth") >= 0 || W.query.indexOf("confess with thy mouth") >= 0)
  } finally {
    Module._load = origLoad
    global.setInterval = realSetInterval
    Object.keys(prev).forEach(function(k) {
      if (prev[k] === undefined) delete process.env[k]
      else process.env[k] = prev[k]
    })
    delete global.document
    delete global.window
    delete global.__dirname
    delete global.require
  }
})
