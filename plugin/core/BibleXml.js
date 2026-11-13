// Pure, dependency-free XML reader for the popular Bible module formats:
// Zefania XML (XMLBIBLE), OSIS, USFM XML and a generic verse/row layout.
// Plain USFM text (\id / \c / \v) is accepted too, since most "USFM" files
// in the wild are text, not XML. It returns raw book labels; canonical book
// ids are resolved by the caller with Bible.bookForLabel. [D]

function decode(value) {
  return String(value === undefined || value === null ? "" : value)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos|nbsp|ndash|mdash|hellip);/gi, function(_, ent) {
      var e = ent.toLowerCase()
      if (e.charAt(0) === "#") {
        var cp = e.charAt(1) === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
        try { return String.fromCodePoint(cp) } catch (err) { return "" }
      }
      return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…" }[e] || _
    })
}

function attrsOf(raw) {
  var out = {}
  var re = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
  var m
  while ((m = re.exec(String(raw || "")))) out[m[1].toLowerCase()] = decode(m[2] !== undefined ? m[2] : m[3])
  return out
}

function node(name, attrs, parent) {
  return { name: String(name || "").toLowerCase(), attrs: attrs || {}, children: [], textParts: [], parent: parent || null }
}

function textOf(n) {
  if (!n) return ""
  if (n.name === "#text") return n.textParts.join("")
  // Interleave text nodes with child elements: inline <W>/<milestone>
  // markup must not move its words to the end of the verse. [D]
  var out = ""
  for (var i = 0; i < n.children.length; i++) out += textOf(n.children[i])
  return out
}

// Text after an empty/self-closing element, up to the next verse or
// chapter. USFM XML and some OSIS exporters put the verse text in sibling
// text nodes instead of inside <verse>. [D]
function textAfter(n, stop) {
  var parent = n && n.parent
  if (!parent) return ""
  var at = parent.children.indexOf(n)
  var out = ""
  for (var i = at + 1; i < parent.children.length; i++) {
    var sib = parent.children[i]
    if (sib.name && stop[sib.name]) break
    out += textOf(sib)
  }
  return out
}

function parseTree(xml) {
  var text = String(xml === undefined || xml === null ? "" : xml)
  var root = node("#document", {})
  var stack = [root]
  var re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([A-Za-z_][\w.:-]*)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g
  var m
  while ((m = re.exec(text))) {
    var current = stack[stack.length - 1]
    if (m[0].slice(0, 9) === "<![CDATA[") {
      var cd = node("#text", {}, current)
      cd.textParts.push(m[0].slice(9, -3))
      current.children.push(cd)
      continue
    }
    if (m[0].slice(0, 4) === "<!--" || m[0].slice(0, 2) === "<?" || m[0].slice(0, 2) === "<!") continue
    if (m[1]) { // closing tag
      if (stack.length > 1 && current.name === m[1].toLowerCase()) stack.pop()
      continue
    }
    if (m[2]) { // open or self-closing
      var child = node(m[2], attrsOf(m[3]), current)
      current.children.push(child)
      if (!m[4]) stack.push(child)
      continue
    }
    if (m[5]) {
      var t = node("#text", {}, current)
      t.textParts.push(decode(m[5]))
      current.children.push(t)
    }
  }
  // The document wrapper is not a real element: unwrap its single root.
  var first = root.children.filter(function(c) { return c.name !== "#document" && c.name !== "#text" && c.name !== "" })[0]
  return first || root
}

function walk(n, name, out) {
  if (!n) return out || []
  out = out || []
  if (n.name === name) out.push(n)
  for (var i = 0; i < n.children.length; i++) walk(n.children[i], name, out)
  return out
}

function kids(n, name) {
  return n ? n.children.filter(function(c) { return c.name === name }) : []
}

function first(n, name) { var l = walk(n, name); return l[0] || null }

function attr(n, names) {
  if (!n) return ""
  for (var i = 0; i < names.length; i++) {
    var v = n.attrs[names[i]]
    if (v !== undefined && String(v).trim()) return String(v).trim()
  }
  return ""
}

function addVerse(out, bookLabel, chapter, verse, text) {
  var t = String(text === undefined || text === null ? "" : text).replace(/\s+/g, " ").trim()
  var c = Number(chapter)
  var v = Number(verse)
  if (!bookLabel || !isFinite(c) || !isFinite(v) || c <= 0 || v <= 0 || !t) return
  out.push({ bookLabel: String(bookLabel).trim(), chapter: c, verse: v, text: t })
}

function meta(name, abbreviation, language, copyright) {
  return {
    name: String(name || "Imported Bible").trim(),
    abbreviation: String(abbreviation || "").trim(),
    language: String(language || "").trim(),
    copyright: String(copyright || "").trim()
  }
}

function zefania(root) {
  var info = first(root, "information")
  var title = attr(first(info, "title"), ["value"]) || textOf(first(info, "title"))
  var m = meta(
    attr(root, ["biblename", "iname", "name"]) || title || "Zefania Bible",
    attr(root, ["abbrev", "iname"]),
    attr(root, ["language", "lang"]),
    textOf(first(first(info, "copyright"), "value")) || textOf(first(info, "copyright"))
  )
  var out = []
  var books = walk(root, "biblebook")
  books.forEach(function(book) {
    var label = attr(book, ["bname", "name", "title"]) || attr(book, ["bnumber"])
    kids(book, "chapter").forEach(function(ch) {
      var c = attr(ch, ["cnumber", "number", "n"])
      kids(ch, "vers").forEach(function(v) {
        addVerse(out, label, c, attr(v, ["vnumber", "number", "n"]), textOf(v))
      })
    })
  })
  return Object.assign(m, { format: "zefania", verses: out })
}

function osis(root) {
  var header = first(root, "header")
  var work = first(header, "work")
  var m = meta(
    attr(work, ["title", "shortTitle"]) || attr(root, ["osisidwork"]) || "OSIS Bible",
    attr(work, ["abbrev"]) || attr(root, ["osisidwork"]),
    attr(work, ["lang"]),
    textOf(first(header, "copyright"))
  )
  var out = []
  walk(root, "div").forEach(function(div) {
    if (String(div.attrs.type || "").toLowerCase() !== "book") return
    var id = attr(div, ["osisid"]) || attr(div, ["id"])
    var label = id.split(".")[0]
    kids(div, "chapter").forEach(function(ch) {
      var c = attr(ch, ["n", "number", "osisid"]).split(".").pop()
      ch.children.forEach(function(v) {
        if (v.name !== "verse") return
        var num = attr(v, ["n", "number", "osisid"]).split(".").pop()
        var text = textOf(v) || textAfter(v, { verse: 1, chapter: 1, div: 1 })
        addVerse(out, label, c, num, text)
      })
    })
  })
  return Object.assign(m, { format: "osis", verses: out })
}

function usfmXml(root) {
  var m = meta(attr(first(root, "book"), ["name"]) || "USFM Bible", "", attr(root, ["lang"]), "")
  var out = []
  walk(root, "book").forEach(function(book) {
    var label = attr(book, ["code", "id", "name"])
    kids(book, "chapter").forEach(function(ch) {
      var c = attr(ch, ["number", "n"])
      ch.children.forEach(function(v) {
        if (v.name !== "verse") return
        var num = attr(v, ["number", "n"])
        var text = textOf(v) || textAfter(v, { verse: 1, chapter: 1, book: 1 })
        addVerse(out, label, c, num, text)
      })
    })
  })
  return Object.assign(m, { format: "usfm", verses: out })
}

// Generic <book><chapter><verse>text</verse> structure, and the common
// <row><book>Gen</book><chapter>1</chapter><verse>1</verse><text>…</text>
// export shape. [D]
function generic(root) {
  var out = []
  var m = meta(attr(root, ["name", "title"]) || "Imported Bible", attr(root, ["abbrev", "abbreviation"]), attr(root, ["lang", "language"]), textOf(first(root, "copyright")))
  var rows = walk(root, "row")
  if (rows.length) {
    rows.forEach(function(row) {
      var label = textOf(first(row, "book")) || attr(first(row, "book"), ["name", "code", "id"])
      var c = textOf(first(row, "chapter")) || attr(first(row, "chapter"), ["number", "n"])
      var v = textOf(first(row, "verse")) || attr(first(row, "verse"), ["number", "n"])
      addVerse(out, label, c, v, textOf(first(row, "text")) || textOf(first(row, "content")))
    })
    return Object.assign(m, { format: "generic", verses: out })
  }
  walk(root, "verse").forEach(function(v) {
    var label = "", c = "", chain = v.parent
    while (chain && chain.name !== "#document") {
      if (!c && chain.name === "chapter") c = attr(chain, ["number", "n", "cnumber"]) || textOf(first(chain, "number") || first(chain, "n"))
      if (!label && chain.name === "book") label = attr(chain, ["name", "code", "id", "bname"]) || textOf(chain)
      chain = chain.parent
    }
    var text = textOf(v) || textAfter(v, { verse: 1, chapter: 1, book: 1 })
    addVerse(out, label, c, attr(v, ["number", "n", "v", "vnumber"]) || textOf(first(v, "number") || first(v, "n")), text)
  })
  return Object.assign(m, { format: "generic", verses: out })
}

// Plain USFM text: \id GEN, \c 1, \v 1 In the beginning…
function usfmText(text) {
  var m = meta("USFM Bible", "", "", "")
  var out = []
  var book = "", chapter = "", buffer = []
  function flush() {
    if (book && chapter && buffer.length) addVerse(out, book, chapter, buffer.shift(), buffer.join(" "))
    buffer = []
  }
  String(text).split(/\r?\n/).forEach(function(line) {
    var id = /^\s*\\id\s+(\S+)/i.exec(line)
    var ch = /^\s*\\c\s+(\d+)/i.exec(line)
    var vs = /^\s*\\v\s+(\d+)\s+([\s\S]*)$/i.exec(line)
    if (id) { flush(); book = id[1]; return }
    if (ch) { flush(); chapter = ch[1]; return }
    if (vs) { flush(); buffer.push(vs[1], vs[2].replace(/\\[a-z]+/gi, "")); return }
    if (buffer.length) buffer.push(line.replace(/\\[a-z]+/gi, "").trim())
  })
  flush()
  m.abbreviation = book
  return Object.assign(m, { format: "usfm-text", verses: out })
}

function parse(xml) {
  var text = String(xml === undefined || xml === null ? "" : xml)
  if (!text.trim()) return null
  // A BOM/whitespace prefix is common in exported XML.
  text = text.replace(/^\uFEFF\s*/, "")
  if (/\\[a-z]{2,3}\s/.test(text) && text.indexOf("<") < 0) return usfmText(text)
  var root = parseTree(text)
  if (!root) return null
  if (root.name === "xmlbible") return zefania(root)
  if (root.name === "osis" || first(root, "osisText")) return osis(root)
  if (root.name === "usfm") return usfmXml(root)
  return generic(root)
}

if (typeof module !== "undefined") {
  module.exports = { parse: parse, parseTree: parseTree, textOf: textOf, decode: decode }
}
