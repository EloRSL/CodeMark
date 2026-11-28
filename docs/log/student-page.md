# Role log: student exam page, editor and runner (timursic2)

What the student exam page, editor and runner code adds to the docs, and where it differs from them. Read it before you use anything from this module. Only timursic2 edits this file; Rok reviews every change. Rules and format: `conventions.md` G20 and section 11.


## Added

Nothing yet.

## Changed

### Runner HTTP cache exception
- Docs: SEC-8.
- Code: SEC-8 holds except for the browser's HTTP cache.
- Why: The HTTP cache is kept so that Pyodide isn't downloaded again on every Run.
- Added: 2026-11-28, pull request #20.

