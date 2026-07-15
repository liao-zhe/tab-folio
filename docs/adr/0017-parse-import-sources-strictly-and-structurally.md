# Parse import sources strictly and structurally

The first Import Preview implementation will accept Netscape Bookmark HTML and a strict line-oriented URL list. It will parse bookmark HTML structurally so source folder paths and order survive, and it will reject malformed or unsupported HTML instead of falling back to broad link scraping. This keeps the user-visible preview faithful to the source rather than silently importing unrelated links from arbitrary text.

## Considered Options

- Extract every URL-looking substring from any input: accepts more pasted content, but turns prose, logs, and webpages into surprising imports and loses source structure.
- Support only browser-export HTML: gives the strongest structure, but unnecessarily excludes the simple one-URL-per-line workflow already exposed by the UI.
- Support structured browser HTML plus strict URL lines: covers the intended workflows with deterministic format detection and diagnostics.

## Consequences

- Netscape Bookmark HTML retains each anchor's source index, decoded title, normalized HTTP(S) URL, ancestor folder path, and original order. Favicon data, timestamps, and unrelated attributes are ignored.
- Plain text accepts one HTTP(S) URL or `title<TAB>URL` per non-empty line. Prose, Markdown link syntax, and embedded URL scraping are not part of this format.
- Input that appears to be HTML but cannot be parsed as bookmark structure returns a typed malformed-or-unsupported outcome rather than being reinterpreted as text.
- Every recognized anchor or input line yields exactly one ordered parse item. Invalid fields and unsupported protocols remain visible as rejected items with typed diagnostics instead of disappearing.
- Parsing performs no Native Bookmark Tree read, duplicate detection, classification, provider request, storage access, or write.
- Source duplicates remain separate Import Candidates at this stage so identity and duplicate policy are resolved consistently by Import Preview.
- Empty input, no recognized candidates, and unsupported format are typed parse outcomes. Resource limits and truncation behavior are defined separately from format semantics.
