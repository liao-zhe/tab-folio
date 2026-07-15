# Separate import preview from classification preview

TabFolio will model Classification Preview and Import Preview as separate concepts and modules. Classification Preview references existing Organizable Bookmarks by native bookmark id and proposes Category Assignment changes; Import Preview references not-yet-native candidates by temporary preview id and proposes create, duplicate-skip, or reject outcomes. Migration Preview remains a specialized Classification Preview because it also moves existing bookmarks, while adding one-time legacy cleanup behavior.

## Considered Options

- Use one generic preview model for every batch workflow: maximizes superficial reuse, but makes identity, validation, apply results, and stale-data rules conditional on preview kind.
- Treat every workflow as unrelated: keeps semantics explicit, but needlessly duplicates the small provider proposal vocabulary and batch outcome patterns.
- Keep distinct domain previews and share only narrow proposal value types: preserves strong invariants without building a generic preview framework.

## Consequences

- AI, local rules, migration data, and manual correction are proposal sources, not additional preview types.
- Classification and Migration apply through the existing-bookmark Category Assignment operation. Import applies through a separate create-bookmark operation with duplicate detection.
- Import candidates never pretend to have a native bookmark id, and Classification Preview items never use temporary import identity.
- Shared provider types may describe a proposed destination, confidence, or reason, but there is no `BasePreview<T>`, generic preview pipeline, or common apply interface.
- The duplicate classifier implementations currently split between the floating script and `src/ai/classifier.ts` are replaced by an explicit provider seam and the appropriate preview module during their respective migration stages.
