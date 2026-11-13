// Pure Bible shaping: reference parsing, canonical keys, the four popular
// XML import formats and the row/action shapes the UI consumes.
const test = require("node:test")
const assert = require("node:assert")
const Bible = require("../plugin/core/Bible.js")
const BibleXml = require("../plugin/core/BibleXml.js")
const RootSearch = require("../plugin/core/RootSearch.js")

test("parseReference reads the common Bible reference spellings", () => {
  const cases = [
    ["rom 10.9", 45, 10, 9, null],
    ["Romans 10:9", 45, 10, 9, null],
    ["Romans 10:9-11", 45, 10, 9, 11],
    ["1 cor 13:4", 46, 13, 4, null],
    ["1cor13:4", 46, 13, 4, null],
    ["Ps 23", 19, 23, null, null],
    ["rom10:9", 45, 10, 9, null],
    ["gen.1.1", 1, 1, 1, null],
    ["john 3:16", 43, 3, 16, null],
    ["Song of Songs 2:1", 22, 2, 1, null],
    ["3 john 1:2", 64, 1, 2, null],
    ["rev 22:21", 66, 22, 21, null],
    ["1john4:8", 62, 4, 8, null]
  ]
  cases.forEach(function(c) {
    const r = Bible.parseReference(c[0])
    assert.ok(r, "parses " + c[0])
    assert.equal(r.bookId, c[1], c[0] + " book")
    assert.equal(r.chapter, c[2], c[0] + " chapter")
    assert.equal(r.verse, c[3], c[0] + " verse")
    assert.equal(r.endVerse, c[4], c[0] + " end verse")
  })
})

test("parseReference leaves calculator input and words alone", () => {
  ;["1.5", "12.3.4", "42", "firefox", "5 kg", "", "   "].forEach(function(q) {
    assert.equal(Bible.parseReference(q), null, q + " is not a reference")
  })
})

test("book labels from popular module formats map to canonical ids", () => {
  const map = { GEN: 1, Gn: 1, "1Co": 46, "1 Corinthians": 46, Psalms: 19, "Song of Songs": 22, "II Timothy": 55, Rev: 66, ap: null }
  Object.keys(map).forEach(function(label) { assert.equal(Bible.bookForLabel(label), map[label], label) })
})

test("verse keys are fixed-width and round-trip", () => {
  const key = Bible.verseKey(45, 10, 9)
  assert.equal(key, "45010009")
  assert.deepEqual(Bible.parseVerseKey(key), { bookId: 45, chapter: 10, verse: 9 })
  assert.equal(Bible.referenceFor(key), "Romans 10:9")
  assert.equal(Bible.referenceFor(key, true), "Rom 10:9")
  assert.equal(Bible.referenceForRange(45, 10, 9, 11), "Romans 10:9-11")
  const keys = Bible.keysForReference(Bible.parseReference("rom 10.9-11"))
  assert.deepEqual(keys, ["45010009", "45010010", "45010011"])
})

test("snippet keeps the hit and terms tokenize the text", () => {
  const text = "because, if thou shalt confess with thy mouth the Lord Jesus"
  assert.match(Bible.snippet(text, "confess", 24), /confess/)
  assert.ok(Bible.terms("Faith, hope & charity!").indexOf("charity") >= 0)
  assert.equal(Bible.versionLabel({ name: "English Standard Version", abbreviation: "ESV" }), "English Standard Version (ESV)")
  const o = Bible.overlay("original", "corrected")
  assert.equal(o.text, "corrected")
  assert.equal(o.corrected, true)
  assert.equal(o.source, "original")
  assert.deepEqual(Bible.overlay("original", undefined), { text: "original", corrected: false, source: "original" })
})

test("BibleXml parses Zefania XML with entities and inline markup", () => {
  const xml = `<?xml version="1.0"?><XMLBIBLE biblename="Sample Bible">
    <INFORMATION><title>Sample Bible</title><copyright>Public domain</copyright></INFORMATION>
    <BIBLEBOOK bnumber="45" bname="Romans">
      <CHAPTER cnumber="10"><VERS vnumber="9">because, if thou shalt <W>confess</W> with thy mouth &amp; believe</VERS></CHAPTER>
    </BIBLEBOOK></XMLBIBLE>`
  const r = BibleXml.parse(xml)
  assert.equal(r.format, "zefania")
  assert.equal(r.name, "Sample Bible")
  assert.equal(r.verses.length, 1)
  assert.equal(r.verses[0].bookLabel, "Romans")
  assert.equal(r.verses[0].chapter, 10)
  assert.equal(r.verses[0].verse, 9)
  assert.equal(r.verses[0].text, "because, if thou shalt confess with thy mouth & believe")
})

test("BibleXml parses OSIS divs and chapters", () => {
  const xml = `<osis><osisText osisIDWork="Sample"><header><work title="OSIS Sample" abbrev="OSS"/></header>
    <div type="book" osisID="Gen"><chapter n="1">
      <verse n="1">In the beginning God created <milestone type="x"/> the heaven</verse>
      <verse n="2">And the earth was without form</verse>
    </chapter></div></osisText></osis>`
  const r = BibleXml.parse(xml)
  assert.equal(r.format, "osis")
  assert.equal(r.verses.length, 2)
  assert.deepEqual(r.verses.map(function(v) { return v.verse }), [1, 2])
  assert.equal(r.verses[0].bookLabel, "Gen")
  assert.equal(r.verses[0].text, "In the beginning God created the heaven")
})

test("BibleXml parses USFM XML, generic rows and plain USFM", () => {
  const usfm = `<usfm version="3.0"><book code="JHN">
    <chapter number="3"><verse number="16">For God so loved the world</verse>
    <verse number="17"/></chapter></book></usfm>`
  const u = BibleXml.parse(usfm)
  assert.equal(u.format, "usfm")
  assert.equal(u.verses.length, 1)
  assert.equal(u.verses[0].bookLabel, "JHN")

  const rows = `<bible name="Rows" abbrev="ROW"><row><book>1 John</book><chapter>4</chapter><verse>8</verse><text>God is love.</text></row></bible>`
  const g = BibleXml.parse(rows)
  assert.equal(g.format, "generic")
  assert.equal(g.verses[0].text, "God is love.")

  const plain = "\\id GEN\n\\c 1\n\\v 1 In the beginning\\p\n\\v 2 And the earth"
  const t = BibleXml.parse(plain)
  assert.equal(t.format, "usfm-text")
  assert.deepEqual(t.verses.map(function(v) { return v.verse }), [1, 2])
  assert.equal(t.verses[0].text, "In the beginning")
})

test("BibleXml decodes numeric/named entities and preserves CDATA", () => {
  const xml = `<bible><book name="Genesis"><chapter number="1">
    <verse number="1">Love &#x2014; &amp; hope</verse>
    <verse number="2"><![CDATA[Raw <tag> & text]]></verse>
  </chapter></book></bible>`
  const r = BibleXml.parse(xml)
  assert.equal(r.verses[0].text, "Love — & hope")
  assert.equal(r.verses[1].text, "Raw <tag> & text")
})

test("RootSearch shapes Bible rows, actions and the About panel", () => {
  assert.ok(RootSearch.BUILTINS.some(function(b) { return b.id === "builtin:bible-search" && b.platform === "windows" }))
  assert.ok(RootSearch.BUILTINS.some(function(b) { return b.id === "builtin:bible-import" }))
  const sections = RootSearch.bibleSections([{
    id: "bible:45010009", key: "45010009", version: "kjv", reference: "Romans 10:9",
    referenceShort: "Rom 10:9", snippet: "because, if thou shalt confess", text: "because...",
    source: "because...", corrected: true, copyright: "Public domain", abbreviation: "KJV", verse: 9
  }])
  assert.equal(sections.length, 1)
  const row = sections[0].rows[0].candidate
  assert.equal(row.kind, "bible-verse")
  assert.equal(row.title, "Romans 10:9")
  assert.equal(row.bibleCorrected, true)
  const acts = RootSearch.actionsFor(row).map(function(a) { return a.id })
  ;["open", "bible-paste", "bible-gateway", "bible-edit", "bible-reset", "bible-copy"].forEach(function(id) {
    assert.ok(acts.indexOf(id) >= 0, id + " is offered")
  })
  const info = RootSearch.aboutFor(row, Date.now()).map(function(r) { return r.label })
  assert.ok(info.indexOf("Reference") >= 0)
  assert.ok(info.indexOf("Translation") >= 0)
})
