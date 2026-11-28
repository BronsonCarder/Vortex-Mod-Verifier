# Correction patch format (version 1)

A patch is NOT a snapshot. Import only a reviewed JSON object with `format: "vortex-mod-verifier.patch"`, `schemaVersion: 1`, `gameId` (the active game), and an `operations` array of 1–500 entries. Each operation carries the exact expected prior value, new value, and plain-text reason. Use local mod IDs from the snapshot, not Nexus numeric IDs. Never invent IDs or replace unrelated rules. All entries are checked before changes are applied.

## Operations

- `set-order`: `modId`, `targetId`, `expected`, `value`, `reason`. Expected and value are null (no rule) or a simple direct rule object e.g. `{"type":"after","reference":{"id":"Other Mod","idHint":"Other Mod","versionMatch":"*"}}`. Existing rule must match exactly. Both mods must be installed and not collections. Only before/after, with local ID references, optional archiveId, matching idHint, and wildcard versionMatch. Complex/ambiguous or missing-target rules are rejected. New rules should use local ID, idHint and wildcard version. Explicit order cycles (including preexisting ones) block order edits; fuzzy targets are not fully resolved.
- `set-overrides`: `modId`, `expected`, `value`, `reason`. Both values are complete lists of unique game-root-relative forward-slash paths, as exported by schema v2. No absolute paths, redactions or parent traversal. Order of entries is not significant. Vortex receives absolute destination paths reconstructed locally. Mod ownership and file existence are not yet checked; only use known valid overrides.
- `set-enabled`: `modId`, `profileId`, `expected`, `value`, `reason`. Values are booleans. Only an installed ordinary mod with an explicit flag in the active profile can be changed. Uses Vortex's enable/disable action with automatic deployment disallowed.

## Example (fictional IDs)
```json
{
  "format": "vortex-mod-verifier.patch",
  "schemaVersion": 1,
  "gameId": "kotor",
  "operations": [
    {
      "kind": "set-order",
      "modId": "Texture Patch",
      "targetId": "Base Textures",
      "expected": null,
      "value": {
        "type": "after",
        "reference": {
          "id": "Base Textures",
          "idHint": "Base Textures",
          "versionMatch": "*"
        }
      },
      "reason": "Ensure the texture patch wins."
    }
  ]
}
```

## Apply and undo

Close game and patching tools. Disable automatic deployment in Vortex. Select Import / Undo, choose a patch, review the preview, and explicitly confirm. The extension writes an inverse patch under `%APPDATA%/Vortex/ModVerifierBackups/undo-*/VortexUndo.json` before dispatching actions, rechecks current values, verifies each change and marks deployment necessary. It does not request deployment. Check Vortex's own warnings before deploying. To undo a successful import, select that inverse patch using Import / Undo; the same stale checks and confirmation apply, and a redo backup is saved.

If an action fails, the extension attempts to reverse completed and partially completed operations and reports incomplete recovery. This is not an atomic Vortex database transaction; a process crash, concurrent edits, or third-party hooks can leave partial state. An inverse patch expects all original changes to have landed; after a crash, take a new snapshot and review a recovery patch instead of forcing it. Backups are local configuration corrections, not backups of installed files or saves. Do not import unknown patches.

Collection editing, dependency edits, complex rule matching, missing-target rule removal, plugin load order, and filesystem provenance are deferred. No automatic cleanup or deployment is performed. Test on a disposable profile or noncritical configuration first.
