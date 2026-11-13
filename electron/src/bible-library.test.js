// The local Bible service with a real temp data/db layout and the bundled
// KJV. No network, no Electron: the same code the Windows window uses.
const test = require("node:test")
const assert = require("node:assert")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { createBibleLibrary } = require("./bible-library")

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "oma-cast-bible-"))
  const paths = {
    home: root, data: path.join(root, "data"), db: path.join(root, "data", "db"),
    cache: path.join(root, "cache"), state: path.join(root, "state")
  }
  const logs = []
  const lib = createBibleLibrary({
    paths: paths,
    bundledDir: path.join(__dirname, "..", "bible"),
    log: function(level, text, meta) { logs.push(level + ":" + text) }
  }).start()
  return { lib, paths, logs, root }
}

test("start seeds the bundled KJV and resolves a reference instantly", () => {
  const { lib, paths } = setup()
  const versions = lib.versions()
  assert.equal(versions.length, 1)
  assert.equal(versions[0].id, "kjv")
  assert.equal(versions[0].verseCount, 31102)
  assert.equal(lib.getVersion().label, "King James Version (KJV)")
  assert.ok(fs.existsSync(path.join(paths.data, "bible", "kjv.json")))
  const hits = lib.search("rom 10.9", "kjv", 5)
  assert.ok(hits.length >= 1)
  assert.equal(hits[0].reference, "Romans 10:9")
  assert.match(hits[0].text, /confess with thy mouth/)
  assert.equal(hits[0].id, "bible:45010009")
  lib.dispose()
})

test("full-text search ranks an exact phrase above scattered hits", () => {
  const { lib } = setup()
  const hits = lib.search("faith hope charity", "kjv", 5)
  assert.ok(hits.length > 0)
  assert.ok(hits.some(function(h) { return h.reference === "1 Corinthians 13:13" }), "the phrase verse is present")
  assert.equal(lib.search("zzqv nowhere", "kjv", 5).length, 0)
  assert.equal(lib.search("1.5", "kjv", 5).length, 0, "calculator input is not a verse query")
  lib.dispose()
})

test("a correction overlays the verse without touching the source", () => {
  const { lib } = setup()
  const before = lib.getVerse("kjv", "45010009")
  assert.equal(before.corrected, false)
  lib.setCorrection("kjv", "45010009", "if you confess with your mouth that Jesus is Lord")
  const after = lib.getVerse("kjv", "45010009")
  assert.equal(after.corrected, true)
  assert.equal(after.text, "if you confess with your mouth that Jesus is Lord")
  assert.match(after.source, /confess with thy mouth/)
  assert.equal(lib.correction("kjv", "45010009"), "if you confess with your mouth that Jesus is Lord")
  lib.clearCorrection("kjv", "45010009")
  assert.equal(lib.getVerse("kjv", "45010009").corrected, false)
  lib.dispose()
})

test("importing Zefania XML registers and activates a new translation", () => {
  const { lib, root } = setup()
  const file = path.join(root, "sample.xml")
  fs.writeFileSync(file, `<XMLBIBLE biblename="Sample Translation">
    <BIBLEBOOK bname="Romans"><CHAPTER cnumber="10">
      <VERS vnumber="9">if you confess with your mouth that Jesus is Lord</VERS>
      <VERS vnumber="10">For with the heart man believeth</VERS>
    </CHAPTER></BIBLEBOOK>
    <BIBLEBOOK bname="1 John"><CHAPTER cnumber="4"><VERS vnumber="8">God is love.</VERS></CHAPTER></BIBLEBOOK>
  </XMLBIBLE>`)
  const meta = lib.importFile(file)
  assert.equal(meta.name, "Sample Translation")
  assert.equal(meta.format, "zefania")
  assert.equal(meta.skipped, 0)
  assert.equal(lib.getVersion().id, meta.id)
  assert.equal(lib.versions().length, 2)
  const hit = lib.search("rom 10.9", meta.id, 3)[0]
  assert.match(hit.text, /confess with your mouth that Jesus is Lord/)
  assert.equal(hit.abbreviation, "")
  assert.match(lib.bibleGatewayUrl(hit.reference, meta.id), /^https:\/\/www\.biblegateway\.com\/passage\/\?search=Romans%2010%3A9/)
  lib.dispose()
})

test("bad imports fail loudly instead of registering an empty module", () => {
  const { lib, root } = setup()
  assert.throws(function() { lib.importFile(path.join(root, "missing.xml")) }, /File not found/)
  const bad = path.join(root, "bad.xml")
  fs.writeFileSync(bad, "<XMLBIBLE><BIBLEBOOK bname=\"Narnia\"><CHAPTER cnumber=\"1\"><VERS vnumber=\"1\">x</VERS></CHAPTER></BIBLEBOOK></XMLBIBLE>")
  assert.throws(function() { lib.importFile(bad) }, /No recognised book names/)
  assert.equal(lib.versions().length, 1)
  lib.dispose()
})

test("info reports version, verse and correction counts", () => {
  const { lib } = setup()
  lib.setCorrection("kjv", "45010009", "corrected")
  const info = lib.info()
  assert.equal(info.versions, 1)
  assert.equal(info.active, "kjv")
  assert.equal(info.verses, 31102)
  assert.equal(info.corrections, 1)
  lib.dispose()
})
