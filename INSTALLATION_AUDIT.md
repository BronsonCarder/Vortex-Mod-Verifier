# Phase 3 — Installation inventory

Use **Export installation audit** in the existing Mod Verifier dialog. Select a managed game, close the game and patching tools, optionally enable SHA-256, and choose a new JSON filename outside the game and staging folders. The report contains only metadata, relative paths, mod IDs and optional hashes; no asset contents are copied. Review filenames and mod IDs before sharing. Existing files are never overwritten by the audit exporter.

## What the report means

- `files`: regular files observed under Vortex's discovered game root, with path, size, mtime and optional SHA-256.
- `manifest-listed`: a JSON deployment manifest in the game folder lists the file. A matching installed mod staging directory associates the claim with a mod ID. It is historical deployment evidence, not proof that the bytes are unchanged.
- `multiple-manifest-claims`: more than one recorded claim exists; no winner is inferred.
- `unattributed`: no parsed deployment manifest claims the file. This includes vanilla assets, manual mods and generated outputs, not just leftovers.
- `staging.comparison`: same file object (hardlink evidence), different size, same size unverified, hash match/difference or unavailable. An in-place write through a hardlink may change both staging and deployed files; matching the staged file does not establish pristine content.
- `missing`: listed paths not seen in the scan. `not-found` applies only to completed scans; incomplete scans use `not-observed`.
- `complete`: false when the walk or available comparison encountered errors, unsafe paths, skipped links, or limits. Review `issues` (up to 1,000 recorded issues).
- `manifests`: parsed JSON deployment files found in the game directory, with accepted-entry counts. No ownership is inferred if none are found.

Only game-root deployment targets are covered; external game-specific folders, binary-only manifests, clean game baselines and generated tool ownership are not included. Manifest placement is assumed to be the deployment destination; absolute paths embedded in manifests are not used. The scanner never follows discovered links/junctions or mutates deployed/staged files. Scan limits: 250,000 directory entries, 500,000 manifest claims, 64 MiB per manifest. Files may change while scanning; hash reads check observed metadata before and after but a scan is not an atomic filesystem snapshot. Keep deployment and patching idle. Hash mode reads every included game file and may be slow on very large games. Persistent baselines and diffs arrive in Phase 4; quarantine is not implemented.

## Tests

`npm test` from the repository root (Node 18+). Phase 3 scanner tests use real temporary files, hashes, hardlinks and junction/symlink fixtures, rather than mocked filesystem operations. Live Windows/Vortex integration is still required.
