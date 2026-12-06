# TFT Squire

A free, personal Teamfight Tactics companion app for Windows: a comp tier list, team builder and
comp overview, with a screenshot-based live tracker planned. No Overwolf, no Riot API.

## Requirements

- Windows 10/11
- Node.js 22.22 or newer

## Develop

```
npm install
npm run dev
```

Every launch starts in user mode, where the meta data (meta comps, item / augment tiers, augment
categories, Best in slot, item champions) is read-only.

## Dev mode and publishing meta data

Press **Ctrl+Shift+D** anywhere in the app (installed or `npm run dev`) for the dev password
prompt. The first time on a PC it asks for a new password and a GitHub token that can push to
this repository: a fine-grained token, only for `tft-squire`, with **Contents: Read and write**.
Both are stored only on that PC, encrypted.

While unlocked, meta data edits go to a local draft that users never see. The **Dev mode** page in
the sidebar lists the changes; **Publish** sends them to every user (the `meta` branch, which
every copy of the app reads on launch), **Discard draft** throws them away, **Lock** ends dev mode
(so does closing the app). Pushing code to main never changes what users see.

## Build the installer

```
npm run package
```

The installer is written to `dist/tft-squire-setup-<version>.exe`. It bundles a fresh copy of
the published meta data, for a first launch without internet.

## Release an update

1. Bump `version` in `package.json` (it must be higher than the last release).
2. Commit and push.
3. Set a GitHub token (with access to this repo) in `GH_TOKEN` and run the release script.
   Never save the token in a file.

   ```
   $env:GH_TOKEN = "<your token>"
   npm run release
   ```

This builds the installer and publishes it as a GitHub Release. Installed copies then update
themselves: on their next launch they download the update in the background, show a small
"will install on restart" notice with a **Restart now** button, and install when the app closes.

See [CLAUDE.md](CLAUDE.md) for the project structure and rules, and
[docs/project-overview.md](docs/project-overview.md) for the plan.
