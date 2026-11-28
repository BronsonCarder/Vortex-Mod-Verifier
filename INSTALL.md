# Phase 1 local test

Download and extract the repository ZIP. In Vortex, open Extensions and use Install from File with a ZIP containing the contents of the `extension` directory at its root (`info.json`, `index.js`, `snapshot.js`). Alternatively, with Vortex closed, copy that directory into `%APPDATA%\Vortex\plugins\vortex-mod-verifier` and restart. The exact extension install location can vary with Vortex configuration. Enable the extension if needed. Open Mod Verifier in the global navigation, select a managed game, and export a JSON snapshot. Canceling the save dialog should leave no output. Inspect the JSON before sharing. No npm install or build is required for the extension. For regression tests, install Node.js 18 or newer and run `npm test` from the repository root.

Phase 1 deliberately excludes import, file scanning, deployment manifests, load order and game-specific diagnostics. Exported rule references are a documented projection, not a lossless import format. Free-form names can still contain private information; review exports. Vortex runtime smoke testing is required.

