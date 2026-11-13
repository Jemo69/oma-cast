# Bundled Bible data

`kjv.json` is the public-domain **King James Version** (first published 1611):
31,102 verses, stored as compact `[verseKey, text]` pairs. `verseKey` is
`book(2) + chapter(3) + verse(3)` in canonical Protestant book order.

Source: [thiagobodruk/bible](https://github.com/thiagobodruk/bible), file
`json/en_kjv.json`. That project's MIT license covers its structure and
tooling only; the KJV text itself is in the public domain in the United
States. It was converted to the compact format here with `plugin/core/Bible.js`
(no text was altered beyond whitespace normalization).

No other translation is bundled: ESV, NIV and similar versions are licensed
works. Users import their own modules through **Bible Search → Import Bible
XML**; supported formats are Zefania XML, OSIS, USFM XML, plain USFM and a
generic `<verse>` / `<row>` layout.
