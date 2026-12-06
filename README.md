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

`npm run dev` is **dev mode**: meta data (meta comps, item / augment tiers, Best in slot, item
champions) can be edited and is saved into `data/`. The installed app is always user mode, where
meta data is read-only.

## Publish meta data

```
npm run publish-meta
```

Checks the meta data, shows what changes for users and asks before publishing it to the `meta`
branch, which every installed copy reads on launch. Pushing code to main never changes what users
see. `npm run publish-meta -- --dry-run` only checks and shows.

## Build the installer

```
npm run package
```

The installer is written to `dist/tft-squire-setup-<version>.exe`. It's a release build (no dev
mode) with the validated meta data bundled (test or scratch comps are left out).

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
