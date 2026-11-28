# Phase 1 local test (0.1.1)

Exit Vortex completely (File > Exit). Download and extract the repository ZIP. Replace the existing `%APPDATA%\Vortex\plugins\vortex-mod-verifier` directory with the repository's `extension` directory, renamed to `vortex-mod-verifier`. Verify index.js, snapshot.js, info.json and package.json are directly inside that folder. Alternatively, ZIP those four files at the archive root and use Extensions > Install from File. Restart Vortex and enable the extension if necessary.

Open the Mods page for any managed game. Look for **Vortex Mod Verifier** in the toolbar (or its overflow/customization menu). Click it, choose export sections and a game, then Export and choose a JSON destination. No npm installation or build is required. If the action is absent, check Extensions for load failures and send the relevant vortex.log lines from %APPDATA%\Vortex along with the Vortex version.

Phase 1 is read-only except for writing the chosen snapshot. It excludes import, file scanning, deployment manifests, load order and game-specific diagnostics. Game-specific text in the dialog describes future features. Rule references are a projection, not a lossless import format. Review exports before sharing. Run `npm test` from the repository root with Node 18+; live Vortex testing is still required.
