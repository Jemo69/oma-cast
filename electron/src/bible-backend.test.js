// The Windows backend's Bible wiring: pushed view, verse rows, actions and
// the local RPC namespace. The library is stubbed so no KJV file is loaded.
const test = require("node:test")
const assert = require("node:assert")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { createBackend } = require("./backend")

const VERSE = {
  id: "bible:45010009", key: "45010009", version: "kjv", reference: "Romans 10:9",
  referenceShort: "Rom 10:9", verse: 9, snippet: "because, if thou shalt confess",
  text: "because, if thou shalt confess with thy mouth the Lord Jesus",
  source: "because, if thou shalt confess with thy mouth the Lord Jesus",
  corrected: false, copyright: "Public domain", abbreviation: "KJV"
}

function stubBible() {
  const calls = { setVersion: [], correction: [], import: [] }
  const lib = {
    revision: 0,
    calls: calls,
    on: function() { return function() {} },
    start: function() { return lib },
    dispose: function() {},
    versions: function() { return [{ id: "kjv", name: "King James Version", abbreviation: "KJV", label: "King James Version (KJV)", verseCount: 31102 }] },
    getVersion: function() { return { id: "kjv", name: "King James Version", abbreviation: "KJV", label: "King James Version (KJV)", verseCount: 31102 } },
    setVersion: function(id) { calls.setVersion.push(id); return lib.getVersion() },
    search: function(q) { return q ? [VERSE] : [] },
    getVerse: function() { return VERSE },
    importFile: function(p) { calls.import.push(p); return { name: "Imported", verseCount: 2, id: "imported-1", skipped: 0, path: p } },
    correction: function() { return "" },
    setCorrection: function(v, k, text) { calls.correction.push(["set", v, k, text]); return VERSE },
    clearCorrection: function(v, k) { calls.correction.push(["clear", v, k]) },
    bibleGatewayUrl: function(ref) { return "https://www.biblegateway.com/passage/?search=" + encodeURIComponent(ref) + "&version=KJV" },
    info: function() { return { versions: 1, active: "kjv", verses: 31102, corrections: 0 } }
  }
  return lib
}

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "oma-cast-bible-be-"))
  const paths = {
    home: root, config: path.join(root, "config"), configFile: path.join(root, "config", "config.json"),
    scriptCommands: path.join(root, "config", "script-commands"),
    data: path.join(root, "data"), db: path.join(root, "data", "db"),
    extensions: path.join(root, "data", "extensions"), extensionSupport: path.join(root, "data", "extension-support"),
    clipboard: path.join(root, "data", "clipboard"), notesAttachments: path.join(root, "data", "notes"),
    cache: path.join(root, "cache"), state: path.join(root, "state"),
    logs: path.join(root, "state", "logs"), backups: path.join(root, "state", "backups"),
    runtime: path.join(root, "runtime")
  }
  const calls = { copy: [], opened: [], pasted: [] }
  const host = {
    copy: function(t) { calls.copy.push(t) },
    openExternal: function(u) { calls.opened.push(u) },
    pasteText: function(t) { calls.pasted.push(t) }
  }
  const apps = { entries: [], loading: false, on: function() {}, refresh: function() {}, launch: function() {}, iconSource: function() { return Promise.resolve("") } }
  const bible = stubBible()
  const backend = createBackend({ paths: paths, host: host, apps: apps, bible: bible }).start()
  return { backend, bible, calls }
}

test("the Bible builtins push the view with the active translation", () => {
  const { backend } = setup()
  const push = backend.callSync("rootSearch.performAction", { id: "builtin:bible-search", action: "open", query: "" })
  assert.equal(push.ok, true)
  assert.equal(push.data.push.kind, "bible")
  assert.equal(push.data.push.version, "kjv")
  const imp = backend.callSync("rootSearch.performAction", { id: "builtin:bible-import", action: "open", query: "" })
  assert.equal(imp.data.push.kind, "bible-import")
  backend.dispose()
})

test("a pushed Bible view searches verse rows through the local service", () => {
  const { backend } = setup()
  const r = backend.callSync("rootSearch.search", { query: "rom 10.9", view: { kind: "bible", version: "kjv" }, filter: "all" })
  assert.equal(r.ok, true)
  const rows = r.data[0].rows
  assert.equal(rows.length, 1)
  assert.equal(rows[0].id, "bible:45010009")
  assert.equal(rows[0].kind, "bible-verse")
  assert.equal(rows[0].title, "Romans 10:9")
  assert.equal(rows[0].bibleText, VERSE.text)
  backend.dispose()
})

test("verse actions copy, paste, open BibleGateway and push the fix editor", () => {
  const { backend, calls } = setup()
  const base = { id: "bible:45010009", query: "", action: "open" }
  assert.deepEqual(backend.callSync("rootSearch.performAction", base).data, { close: true, hud: "Copied to Clipboard" })
  assert.equal(calls.copy[0], VERSE.text)
  assert.equal(backend.callSync("rootSearch.performAction", Object.assign({}, base, { action: "bible-paste" })).data.close, true)
  assert.equal(calls.pasted[0], VERSE.text)
  backend.callSync("rootSearch.performAction", Object.assign({}, base, { action: "bible-gateway" }))
  assert.match(calls.opened[0], /biblegateway\.com/)
  const edit = backend.callSync("rootSearch.performAction", Object.assign({}, base, { action: "bible-edit" }))
  assert.equal(edit.data.push.kind, "bible-edit")
  assert.equal(edit.data.push.key, "45010009")
  assert.equal(edit.data.push.value, VERSE.text)
  backend.dispose()
})

test("getActions and About describe a Bible row", () => {
  const { backend } = setup()
  const acts = backend.callSync("rootSearch.getActions", { id: "bible:45010009" })
  assert.equal(acts.ok, true)
  const ids = acts.data.map(function(a) { return a.id })
  assert.ok(ids.indexOf("bible-edit") >= 0)
  assert.ok(ids.indexOf("bible-gateway") >= 0)
  const info = backend.callSync("rootSearch.getItemInfo", { id: "bible:45010009", query: "" })
  assert.ok(info.data.some(function(r) { return r.label === "Reference" }))
  backend.dispose()
})

test("the bible RPC namespace exposes versions, import, fixes and URLs", () => {
  const { backend, bible, calls } = setup()
  assert.equal(backend.callSync("bible.versions", null).data.length, 1)
  assert.equal(backend.callSync("bible.getVersion", null).data.id, "kjv")
  assert.ok(backend.callSync("bible.search", { query: "rom 10.9", version: "kjv" }).data.length > 0)
  assert.equal(backend.callSync("bible.setVersion", { id: "kjv" }).ok, true)
  assert.deepEqual(bible.calls.setVersion, ["kjv"])
  assert.equal(backend.callSync("bible.importFile", { path: "C:\\bible.xml" }).ok, true)
  assert.deepEqual(bible.calls.import, ["C:\\bible.xml"])
  assert.equal(backend.callSync("bible.correctionSet", { version: "kjv", key: "45010009", text: "fixed" }).ok, true)
  assert.deepEqual(bible.calls.correction[0], ["set", "kjv", "45010009", "fixed"])
  assert.equal(backend.callSync("bible.correctionClear", { version: "kjv", key: "45010009" }).ok, true)
  assert.match(backend.callSync("bible.gatewayUrl", { reference: "Romans 10:9", version: "kjv" }).data, /biblegateway/)
  assert.ok(backend.callSync("system.info", null).data.bible.versions === 1)
  backend.dispose()
})
