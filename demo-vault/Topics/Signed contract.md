---
documentId: 2026-0042
counterparty:
  shortName: Acme Supplies
aliasProperties:
  - documentId
  - counterparty.shortName
---

# Signed contract

Its document number and its counterparty are properties, written once. The `aliasProperties` list above names the properties whose values also name the note, so it is found as `2026-0042` and as `Acme Supplies` without copying either value into `aliases` - which is what [06 Titles](<../06 Titles.md>) shows.
