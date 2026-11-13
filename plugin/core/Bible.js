// Bible shaping logic shared by the Windows backend and the node tests.
// Pure JS: no Qt, no Electron, no fs. It owns the canonical book table,
// reference parsing, verse keys and search-text helpers; I/O lives in
// electron/src/bible-library.js and never imports this module. [D]

// Canonical 66-book order. id | full name | abbreviation | extra aliases.
// The alias strings fold into bookAliases below (compact, lowercase). [D]
var BOOKS = [
  [1, "Genesis", "Gen", "gn genesis"],
  [2, "Exodus", "Ex", "exo exodus"],
  [3, "Leviticus", "Lev", "levi leviticus"],
  [4, "Numbers", "Num", "nm numbers"],
  [5, "Deuteronomy", "Deut", "deu deuteronomy"],
  [6, "Joshua", "Josh", "jos joshua"],
  [7, "Judges", "Judg", "jdg judges"],
  [8, "Ruth", "Ruth", "ru"],
  [9, "1 Samuel", "1 Sam", "1sa samuel 1 firstsamuel isamuel"],
  [10, "2 Samuel", "2 Sam", "2sa samuel 2 secondsamuel iisamuel"],
  [11, "1 Kings", "1 Kgs", "1ki 1king firstkings ikings"],
  [12, "2 Kings", "2 Kgs", "2ki 2king secondkings iikings"],
  [13, "1 Chronicles", "1 Chr", "1ch 1chronicles firstchronicles ichronicles"],
  [14, "2 Chronicles", "2 Chr", "2ch 2chronicles secondchronicles iichronicles"],
  [15, "Ezra", "Ezra", "ezr"],
  [16, "Nehemiah", "Neh", "neh nehemiah"],
  [17, "Esther", "Esth", "est esther"],
  [18, "Job", "Job", "job"],
  [19, "Psalms", "Ps", "psa psalm psalms"],
  [20, "Proverbs", "Prov", "pr pro proverb proverbs"],
  [21, "Ecclesiastes", "Eccl", "ecc ecclesiastes"],
  [22, "Song of Solomon", "Song", "sos canticles songofsongs songofsolomon songofsong song|of|songs"],
  [23, "Isaiah", "Isa", "isaiah"],
  [24, "Jeremiah", "Jer", "jer jeremiah"],
  [25, "Lamentations", "Lam", "la lamentations"],
  [26, "Ezekiel", "Ezek", "eze ezekiel"],
  [27, "Daniel", "Dan", "daniel"],
  [28, "Hosea", "Hos", "hosea"],
  [29, "Joel", "Joel", "joel"],
  [30, "Amos", "Amos", "amos"],
  [31, "Obadiah", "Obad", "ob obadiah"],
  [32, "Jonah", "Jon", "jonah"],
  [33, "Micah", "Mic", "micah"],
  [34, "Nahum", "Nah", "nahum"],
  [35, "Habakkuk", "Hab", "hab habakkuk"],
  [36, "Zephaniah", "Zeph", "zep zephaniah"],
  [37, "Haggai", "Hag", "hag haggai"],
  [38, "Zechariah", "Zech", "zec zechariah"],
  [39, "Malachi", "Mal", "mal malachi"],
  [40, "Matthew", "Matt", "mt mat matthew"],
  [41, "Mark", "Mark", "mk mrk"],
  [42, "Luke", "Luke", "lk luk"],
  [43, "John", "John", "jhn joh"],
  [44, "Acts", "Acts", "theacts act"],
  [45, "Romans", "Rom", "ro rm romans"],
  [46, "1 Corinthians", "1 Cor", "1co corinthians1 firstcorinthians icorinthians 1corinthians"],
  [47, "2 Corinthians", "2 Cor", "2co corinthians2 secondcorinthians iicorinthians 2corinthians"],
  [48, "Galatians", "Gal", "ga galatians"],
  [49, "Ephesians", "Eph", "ephesians"],
  [50, "Philippians", "Phil", "php philippians"],
  [51, "Colossians", "Col", "col colossians"],
  [52, "1 Thessalonians", "1 Thess", "1th thessalonians1 firstthessalonians ithessalonians 1thessalonians"],
  [53, "2 Thessalonians", "2 Thess", "2th thessalonians2 secondthessalonians iithessalonians 2thessalonians"],
  [54, "1 Timothy", "1 Tim", "1ti timothy1 firsttimothy itimothy 1timothy"],
  [55, "2 Timothy", "2 Tim", "2ti timothy2 secondtimothy iitimothy 2timothy"],
  [56, "Titus", "Titus", "tit"],
  [57, "Philemon", "Philem", "phm philemon"],
  [58, "Hebrews", "Heb", "heb hebrews"],
  [59, "James", "Jas", "jms james"],
  [60, "1 Peter", "1 Pet", "1pe peter1 firstpeter ipeter 1peter"],
  [61, "2 Peter", "2 Pet", "2pe peter2 secondpeter iipeter 2peter"],
  [62, "1 John", "1 John", "1jn john1 firstjohn ijohn 1john"],
  [63, "2 John", "2 John", "2jn john2 secondjohn iijohn 2john"],
  [64, "3 John", "3 John", "3jn john3 thirdjohn iiijohn 3john"],
  [65, "Jude", "Jude", "jud jude"],
  [66, "Revelation", "Rev", "rv revelation revelations apocalypse"]
]

var BY_ID = {}
var ALIASES = [] // { alias, id } sorted longest-first for reference parsing

function compact(value) {
  return String(value === undefined || value === null ? "" : value)
    .toLowerCase().replace(/[^a-z0-9]/g, "")
}

for (var i = 0; i < BOOKS.length; i++) {
  var b = BOOKS[i]
  var book = { id: b[0], name: b[1], abbreviation: b[2] }
  BY_ID[b[0]] = book
  // "|" joins the words of a multi-word alias ("song|of|songs"); spaces
  // separate individual aliases.
  var raw = [b[1], b[2]].concat(String(b[3] || "").split(/\s+/).map(function(x) { return x.replace(/\|/g, " ") }))
  var seen = {}
  function add(alias, words) {
    // Single-character aliases ("1", "2", "3" from numbered book names)
    // would parse "1.5" as 1 Samuel 5 — they must never match. [D]
    if (!alias || alias.length < 2) return
    var key = words.join(" ")
    if (seen[key]) return
    seen[key] = true
    ALIASES.push({ alias: alias, words: words, id: b[0] })
  }
  for (var j = 0; j < raw.length; j++) {
    var a = compact(raw[j])
    if (!a) continue
    add(a, [a])                                    // "1john4:8", "1cor13:4"
    var parts = String(raw[j]).toLowerCase().split(/[\s.]+/).filter(function(x) { return x })
    if (parts.length > 1) add(a, parts)            // "1 John 4:8", "1. John"
  }
}
ALIASES.sort(function(x, y) { return y.alias.length - x.alias.length })

function escapeRegExp(value) { return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") }

// Precompiled once: reference parsing runs on every keystroke in the Bible
// view, so building ~200 RegExp objects per key would be pure waste.
// Separators are allowed BETWEEN words only — "john 3:16" must not match
// the compact alias "john3" (3 John). [D]
for (var a = 0; a < ALIASES.length; a++) {
  ALIASES[a].re = new RegExp("^" + ALIASES[a].words.map(escapeRegExp).join("[\\s.]+") + "(?=$|[\\s.:-]|[0-9])", "i")
}

// Match a book name at the start of s. Words may be separated by spaces or
// dots ("1 John", "1. John", "1.John"); compact aliases ("1john") also match
// with no separator. The lookahead keeps "jn" from eating "john" when a
// longer alias exists (aliases are tried longest-first). [D]
function matchBook(s) {
  var text = String(s === undefined || s === null ? "" : s)
  for (var i = 0; i < ALIASES.length; i++) {
    var m = ALIASES[i].re.exec(text)
    if (m) return { id: ALIASES[i].id, rest: text.slice(m[0].length) }
  }
  return null
}

// "rom 10.9", "Romans 10:9-11", "1 cor 13:4", "Ps 23", "rom10:9".
// Returns null for anything that does not start with a known book — so
// "1.5" and "42" stay calculator input instead of becoming verse rows. [D]
function parseReference(input) {
  var s = String(input === undefined || input === null ? "" : input).trim()
  if (!s) return null
  var hit = matchBook(s)
  if (!hit) return null
  var m = /^[\s.:]*(\d{1,3})(?:[\s.:]+(\d{1,3}))?(?:[\s.:]+(\d{1,3}))?(?:\s*(?:-|–|—|to)\s*(\d{1,3}))?/i.exec(hit.rest)
  if (!m) return null
  var book = BY_ID[hit.id]
  var chapter = Number(m[1])
  var verse = m[2] ? Number(m[2]) : null
  var endVerse = m[4] ? Number(m[4]) : null
  if (!endVerse && m[3]) endVerse = Number(m[3]) // "10:9.11" reads as a range
  if (verse === null && endVerse !== null) { endVerse = null }
  return {
    bookId: book.id,
    book: book.name,
    chapter: chapter,
    verse: verse,
    endVerse: endVerse,
    raw: s.trim()
  }
}

// Map a book label from imported XML ("GEN", "1Co", "Psalms", "Song of
// Songs") onto a canonical id. Number-word and trailing "1/2/3" variants
// are folded in so Zefania's "1Cor" and OSIS's "1Cor" both land right. [D]
function bookForLabel(label) {
  var key = compact(label)
  if (!key) return null
  // Whole spelled-out ordinals only. Roman "i"/"ii" cannot be substituted
  // on a compact string ("genesis" → "genes1s"); those forms are aliases.
  var numberWords = { first: "1", second: "2", third: "3" }
  for (var word in numberWords) key = key.split(word).join(numberWords[word])
  var pref = /^the/.test(key) ? key.slice(3) : key
  for (var i = 0; i < ALIASES.length; i++) {
    if (ALIASES[i].alias === key || ALIASES[i].alias === pref) return ALIASES[i].id
  }
  return null
}

function pad(value, width) {
  var s = String(Math.max(0, Number(value) || 0))
  while (s.length < width) s = "0" + s
  return s
}

// Fixed-width sortable key: book(2) + chapter(3) + verse(3).
function verseKey(bookId, chapter, verse) {
  return pad(bookId, 2) + pad(chapter, 3) + pad(verse, 3)
}

function parseVerseKey(key) {
  var s = String(key || "")
  if (!/^\d{8}$/.test(s)) return null
  return { bookId: Number(s.slice(0, 2)), chapter: Number(s.slice(2, 5)), verse: Number(s.slice(5, 8)) }
}

function referenceFor(key, abbreviate) {
  var parts = parseVerseKey(key)
  if (!parts) return ""
  var book = BY_ID[parts.bookId]
  if (!book) return ""
  return (abbreviate ? book.abbreviation : book.name) + " " + parts.chapter + ":" + parts.verse
}

function referenceForRange(bookId, chapter, verse, endVerse, abbreviate) {
  var book = BY_ID[bookId]
  if (!book) return ""
  var name = abbreviate ? book.abbreviation : book.name
  var tail = chapter + ":" + verse
  if (endVerse && endVerse > verse) tail += "-" + endVerse
  return name + " " + tail
}

// Keys for a parsed reference. Chapter-only matches every verse in the
// chapter (the library caps how many it returns). [D]
function keysForReference(ref, chapterVerseCount) {
  if (!ref) return []
  var limit = typeof chapterVerseCount === "function" ? chapterVerseCount(ref.bookId, ref.chapter) : 176
  var from = ref.verse || 1
  var to = ref.endVerse || (ref.verse ? from : Math.max(1, Math.min(limit, 176)))
  var keys = []
  for (var v = from; v <= Math.min(to, 176); v++) keys.push(verseKey(ref.bookId, ref.chapter, v))
  return keys
}

function normalizeText(text) {
  return String(text === undefined || text === null ? "" : text)
    .replace(/\s+/g, " ").trim()
}

// Search snippet: keep the tail around the first hit, with an ellipsis on
// whichever side was cut. LTR-safe (the DOM elides about it elsewhere). [D]
function snippet(text, query, max) {
  var t = normalizeText(text)
  var size = Math.max(40, Number(max) || 78)
  var needle = normalizeText(query).toLowerCase()
  var at = needle ? t.toLowerCase().indexOf(needle) : -1
  if (at < 0) return t.length <= size ? t : "…" + t.slice(t.length - size)
  var start = Math.max(0, at - Math.floor(size / 4))
  var end = Math.min(t.length, at + needle.length + size - (at - start))
  return (start > 0 ? "…" : "") + t.slice(start, end) + (end < t.length ? "…" : "")
}

function terms(text) {
  var out = normalizeText(text).toLowerCase().match(/[a-z0-9']{2,}/g) || []
  return out
}

function versionLabel(module) {
  var name = String((module && module.name) || "Bible")
  var abbr = String((module && module.abbreviation) || "").trim()
  return abbr ? name + " (" + abbr + ")" : name
}

function correctionKey(versionId, key) { return String(versionId) + "|" + String(key) }

// The overlay a correction applies: source text stays untouched on disk so
// "Reset to Source" is always available. [D]
function overlay(sourceText, correction) {
  var has = typeof correction === "string"
  return {
    text: has ? correction : String(sourceText || ""),
    corrected: has,
    source: String(sourceText || "")
  }
}

if (typeof module !== "undefined") {
  module.exports = {
    BOOKS: BOOKS,
    ALIASES: ALIASES,
    bookForLabel: bookForLabel,
    parseReference: parseReference,
    verseKey: verseKey,
    parseVerseKey: parseVerseKey,
    referenceFor: referenceFor,
    referenceForRange: referenceForRange,
    keysForReference: keysForReference,
    normalizeText: normalizeText,
    snippet: snippet,
    terms: terms,
    versionLabel: versionLabel,
    correctionKey: correctionKey,
    overlay: overlay
  }
}
