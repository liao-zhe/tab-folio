# Offer a Migration Preview for legacy categoryOverrides

Labels: ready-for-agent
User stories covered: 26, 27

## What to build

Handle users who already have local TabFolio category overrides from the prototype model. On upgrade, legacy local category assignments should be offered as a one-time Migration Preview. Applying the preview moves bookmarks into native Category Folders. Dismissing or completing the migration retires the legacy overrides as normal category truth so future reloads match the Native Bookmark Tree.

## Acceptance criteria

- [ ] Legacy local category override data is detected without using it as normal category truth.
- [ ] Detected legacy assignments are presented as a Migration Preview with item counts and target Category Folders.
- [ ] Users can apply the Migration Preview to move native bookmarks into target Category Folders.
- [ ] Users can dismiss or skip migration without TabFolio continuing to display legacy override categories as truth.
- [ ] After apply or dismiss, legacy override state is cleared, marked migrated, or otherwise ignored for normal category calculation.
- [ ] Reloading after migration derives categories only from the Native Bookmark Tree.
- [ ] Tests cover detection, preview generation, apply, dismiss, and post-migration reload behavior.

## Blocked by

#006 Apply Classification Preview to native bookmarks
