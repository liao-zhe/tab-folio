# Snapshot transfer limits

Status: A09 baseline, fixed until browser-family evidence justifies a change.

The Background Bookmark Snapshot transfer codec uses these aggregate ceilings:

- Frame wire size: less than 2 MiB per runtime message.
- Frame payload size: 768 KiB before envelope overhead.
- Complete serialized Snapshot size: 8 MiB.
- Complete decoded Snapshot node count: 100,000 semantic nodes.

These are product ceilings, not adaptive pagination knobs. If a complete Snapshot exceeds either aggregate ceiling, the authorized Port returns `snapshot-limit-exceeded`; it must not truncate the tree, install partial data, or use bookmark events as repair data.

For write-through operations, the server preflights the current complete Snapshot against the same aggregate ceilings before entering native dispatch. For A09's strict move boundary, the operation does not add nodes, so a current Snapshot that cannot be transferred safely also cannot produce a safe known post-write Snapshot.

Changing any ceiling requires a new measurement note before release with:

- representative Chromium-family and Firefox-family bookmark trees;
- encoded total bytes, node count, frame count, and largest frame wire size;
- memory and responsiveness observations for hydrate, refresh, and one known write-through operation;
- the exact commit and browser versions used for the measurement.

Until that evidence exists, the constants in `src/extension/backgroundBookmarkSnapshotTransfer.ts` are the release ceiling source of truth.
