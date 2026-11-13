// Windows Bible service: module registry, import, search and translation
// fixes. All I/O is behind this file so the shaping in plugin/core stays
// pure and unit-testable. Verses are stored as compact [key, text] pairs in
// data/bible/<id>.json; the small bible.json store holds the registry,
// active version and per-verse corrections. [D]
var fsMod = require("fs")
var pathMod = require("path")
var Bible = require("../../plugin/core/Bible.js")
var BibleXml = require("../../plugin/core/BibleXml.js")
var Schema = require("../../plugin/core/Schema.js")
var jsonStore = require("./json-store.js")

function slug(text) {
  return String(text || "bible").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 36) || "bible"
}

function hash(text) {
  var h = 2166136261
  for (var i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = (h * 16777619) >>> 0 }
  return h.toString(36)
}

function createBibleLibrary(opts) {
  opts = opts || {}
  var paths = opts.paths || {}
  var fs = opts.fs || fsMod
  var pathLib = opts.path || pathMod
  var log = opts.log || function() {}
  var bundledDir = opts.bundledDir || pathLib.join(__dirname, "..", "bible")
  var dir = pathLib.join(paths.data || "", "bible")
  var store = opts.store || jsonStore.createStore({
    path: pathLib.join(paths.db || "", Schema.documents.bible.file),
    migrations: Schema.documents.bible.migrations,
    now: opts.now || Date.now
  })
  var listeners = []
  var modules = {}
  var indexes = {}
  var revision = 0

  function notify(method, data) { listeners.slice().forEach(function(cb) { cb(method, data) }) }
  function bump() { revision++; notify("bible.revision", { revision: revision }) }

  var api = {
    store: store,
    get revision() { return revision },
    on: function(cb) { listeners.push(cb); return function() { listeners = listeners.filter(function(f) { return f !== cb }) } }
  }

  function registry() { return store.loaded ? (store.doc.versions || {}) : {} }
  function activeId() {
    var list = Object.keys(registry())
    var id = store.loaded ? String(store.doc.active || "") : ""
    if (registry()[id]) return id
    if (registry().kjv) return "kjv"
    return list.sort()[0] || ""
  }

  api.start = function() {
    try { fs.mkdirSync(dir, { recursive: true }) } catch (e) { log("error", "cannot create " + dir + ": " + (e && e.message || e)) }
    store.start()
    store.on("changed", bump)
    store.on("message", function(level, text, meta) { log(level, "bible store", text, meta) })
    // Seed the bundled public-domain KJV on first run. Its file lives in
    // data/bible like any imported module, so one code path loads them all.
    if (!registry().kjv) {
      try {
        var bundled = pathLib.join(bundledDir, "kjv.json")
        if (fs.existsSync(bundled)) {
          var parsed = JSON.parse(fs.readFileSync(bundled, "utf8"))
          writeModule(parsed, pathLib.join(dir, "kjv.json"))
          store.update(function(doc) {
            doc.versions.kjv = metaOf(parsed, "kjv", "bundled")
            if (!doc.active) doc.active = "kjv"
          })
          log("info", "bible", "bundled KJV registered", { verses: parsed.verses.length })
        }
      } catch (e) { log("error", "bible", "could not seed KJV: " + (e && e.message || e)) }
    }
    if (!registry()[activeId()] && activeId()) store.update(function(doc) { doc.active = activeId() })
    notify("bible.versionChanged", { version: activeId() })
    return api
  }

  function metaOf(module, id, source) {
    return {
      id: id,
      name: String(module.name || id),
      abbreviation: String(module.abbreviation || ""),
      language: String(module.language || ""),
      copyright: String(module.copyright || ""),
      format: String(module.format || "json"),
      source: source,
      verseCount: Array.isArray(module.verses) ? module.verses.length : 0,
      importedAt: source === "bundled" ? 0 : Date.now()
    }
  }

  function writeModule(module, file) {
    var tmp = file + ".tmp"
    fs.writeFileSync(tmp, JSON.stringify(module))
    fs.renameSync(tmp, file)
  }

  function moduleFile(id) { return pathLib.join(dir, String(id).replace(/[^a-z0-9_-]/gi, "") + ".json") }

  function load(id) {
    if (modules[id]) return modules[id]
    if (!registry()[id]) throw new Error("Unknown Bible version " + id)
    var file = moduleFile(id)
    if (!fs.existsSync(file)) throw new Error("Bible module " + id + " is missing. Import it again.")
    var raw = JSON.parse(fs.readFileSync(file, "utf8"))
    var byKey = {}
    var order = []
    ;(raw.verses || []).forEach(function(pair) {
      if (!Array.isArray(pair) || pair.length < 2) return
      var key = String(pair[0])
      if (!byKey[key]) order.push(key)
      byKey[key] = String(pair[1] === undefined || pair[1] === null ? "" : pair[1])
    })
    order.sort()
    var m = { meta: registry()[id], byKey: byKey, order: order, texts: order.map(function(k) { return byKey[k].toLowerCase() }) }
    modules[id] = m
    return m
  }

  function ensure(id) { return load(String(id || activeId())) }

  function indexOf(id) {
    if (indexes[id]) return indexes[id]
    var m = ensure(id)
    var map = new Map()
    for (var i = 0; i < m.order.length; i++) {
      var words = Bible.terms(m.texts[i])
      for (var w = 0; w < words.length; w++) {
        var list = map.get(words[w])
        if (!list) { list = []; map.set(words[w], list) }
        list.push(i)
      }
    }
    indexes[id] = map
    return map
  }

  function correction(id, key) { return store.loaded ? store.doc.corrections[Bible.correctionKey(id, key)] : undefined }

  function resultAt(m, id, at, query) {
    var key = m.order[at]
    var entry = Bible.overlay(m.byKey[key], correction(id, key))
    var parts = Bible.parseVerseKey(key)
    return {
      id: "bible:" + key,
      key: key,
      version: id,
      reference: Bible.referenceFor(key, false),
      referenceShort: Bible.referenceFor(key, true),
      chapter: parts ? parts.chapter : 0,
      verse: parts ? parts.verse : 0,
      text: entry.text,
      source: entry.source,
      corrected: entry.corrected,
      snippet: Bible.snippet(entry.text, query, 76),
      abbreviation: m.meta.abbreviation || "",
      copyright: m.meta.copyright || ""
    }
  }

  api.versions = function() {
    var all = Object.keys(registry()).map(function(id) { return registry()[id] })
    all.sort(function(a, b) {
      if (a.id === "kjv") return -1
      if (b.id === "kjv") return 1
      return String(a.name).localeCompare(String(b.name))
    })
    return all
  }

  api.getVersion = function() {
    var id = activeId()
    if (!id) return null
    var m = registry()[id]
    return { id: id, name: m.name, abbreviation: m.abbreviation, label: Bible.versionLabel(m), verseCount: m.verseCount }
  }

  api.setVersion = function(id) {
    id = String(id || "")
    if (!registry()[id]) throw new Error("Unknown Bible version " + id)
    store.update(function(doc) { doc.active = id })
    notify("bible.versionChanged", { version: id })
    return api.getVersion()
  }

  api.getVerse = function(id, key) {
    id = String(id || activeId())
    key = String(key || "")
    var m = ensure(id)
    if (!m.byKey[key]) throw new Error("Verse not found in " + m.meta.name)
    return resultAt(m, id, m.order.indexOf(key), "")
  }

  // Reference hits resolve directly by key — no scan at all. Full-text
  // queries hit the inverted index built once per module; scoring is a
  // small integer pass over the first token's postings. [D]
  api.search = function(query, versionId, limit) {
    var q = String(query === undefined || query === null ? "" : query).trim()
    var id = String(versionId || activeId())
    var cap = Math.max(1, Math.min(50, Number(limit) || 10))
    var m = ensure(id)
    var ref = Bible.parseReference(q)
    if (ref) {
      var keys = Bible.keysForReference(ref, function(b, c) {
        for (var i = 0; i < m.order.length; i++) {
          var parts = Bible.parseVerseKey(m.order[i])
          if (parts && parts.bookId === b && parts.chapter === c) return parts.verse
        }
        return 176
      })
      var refs = []
      for (var k = 0; k < keys.length && refs.length < cap; k++) {
        if (m.byKey[keys[k]]) refs.push(resultAt(m, id, m.order.indexOf(keys[k]), q))
      }
      if (refs.length) return refs
    }
    var words = Bible.terms(q)
    if (!words.length) return []
    var map = indexOf(id)
    var base = map.get(words[0]) || []
    if (!base.length) return []
    var scores = new Map()
    for (var t = 0; t < words.length; t++) {
      var list = map.get(words[t])
      if (!list) continue
      for (var j = 0; j < list.length; j++) scores.set(list[j], (scores.get(list[j]) || 0) + 1)
    }
    var rank = []
    scores.forEach(function(score, at) { rank.push({ at: at, score: score }) })
    var lowered = q.toLowerCase()
    rank.sort(function(a, b) {
      if (a.score !== b.score) return b.score - a.score
      // Phrase bonus keeps "faith hope charity" above scattered words.
      if (!m.texts[b.at].includes(lowered) && m.texts[a.at].includes(lowered)) return -1
      if (!m.texts[a.at].includes(lowered) && m.texts[b.at].includes(lowered)) return 1
      return a.at - b.at
    })
    return rank.slice(0, cap).map(function(r) { return resultAt(m, id, r.at, q) })
  }

  api.importFile = function(filePath) {
    var file = String(filePath === undefined || filePath === null ? "" : filePath).trim()
    if (!file) throw new Error("Type the path to a Bible XML file first")
    if (!fs.existsSync(file)) throw new Error("File not found: " + file)
    var text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")
    var parsed = BibleXml.parse(text)
    if (!parsed || !parsed.verses.length) throw new Error("No verses found. Expected Zefania XML, OSIS, USFM XML or generic <verse> modules.")
    var pairs = []
    var skipped = 0
    parsed.verses.forEach(function(v) {
      var book = Bible.bookForLabel(v.bookLabel)
      if (!book) { skipped++; return }
      pairs.push([Bible.verseKey(book, v.chapter, v.verse), v.text])
    })
    if (!pairs.length) throw new Error("No recognised book names in " + file + " (first: " + parsed.verses[0].bookLabel + ")")
    pairs.sort(function(a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0 })
    var meta = metaOf(parsed, "", "imported")
    var id = slug(meta.name) + "-" + hash(meta.name + pairs[0][1] + pairs[pairs.length - 1][1]).slice(0, 6)
    meta.id = id
    meta.format = parsed.format
    meta.verseCount = pairs.length
    writeModule(Object.assign({}, meta, { verses: pairs }), moduleFile(id))
    store.update(function(doc) {
      doc.versions[id] = meta
      doc.active = id
    })
    if (modules[id]) delete modules[id]
    if (indexes[id]) delete indexes[id]
    bump()
    notify("bible.versionChanged", { version: id })
    log("info", "bible", "imported " + meta.name, { id: id, verses: pairs.length, skipped: skipped, format: parsed.format })
    return Object.assign({}, meta, { skipped: skipped, path: file })
  }

  api.correction = function(id, key) {
    var value = correction(String(id || activeId()), String(key || ""))
    return typeof value === "string" ? value : ""
  }

  api.setCorrection = function(id, key, text) {
    id = String(id || activeId())
    key = String(key || "")
    var value = String(text === undefined || text === null ? "" : text).replace(/\r\n?/g, "\n").trim()
    if (!value) throw new Error("Type the corrected text first")
    if (value.length > 20000) throw new Error("That correction is too long")
    var m = ensure(id)
    if (!m.byKey[key]) throw new Error("Verse not found in " + m.meta.name)
    store.update(function(doc) { doc.corrections[Bible.correctionKey(id, key)] = value })
    notify("bible.correctionChanged", { version: id, key: key })
    return resultAt(m, id, m.order.indexOf(key), "")
  }

  api.clearCorrection = function(id, key) {
    id = String(id || activeId())
    key = String(key || "")
    store.update(function(doc) { delete doc.corrections[Bible.correctionKey(id, key)] })
    notify("bible.correctionChanged", { version: id, key: key })
    return null
  }

  api.bibleGatewayUrl = function(reference, versionId) {
    var id = String(versionId || activeId())
    var m = registry()[id] || {}
    var abbr = String(m.abbreviation || "KJV")
    var ref = String(reference || "").replace(/\s+/g, " ").trim()
    return "https://www.biblegateway.com/passage/?search=" + encodeURIComponent(ref) + "&version=" + encodeURIComponent(abbr)
  }

  api.info = function() {
    var ids = Object.keys(registry())
    var corrections = store.loaded ? Object.keys(store.doc.corrections || {}).length : 0
    return {
      versions: ids.length,
      active: activeId(),
      verses: ids.reduce(function(n, id) { return n + (registry()[id].verseCount || 0) }, 0),
      corrections: corrections,
      dir: dir
    }
  }

  api.dispose = function() { store.dispose() }

  return api
}

if (typeof module !== "undefined") {
  module.exports = { createBibleLibrary: createBibleLibrary }
}
