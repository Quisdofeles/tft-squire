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

## Build the installer

```
npm run package
```

The installer is written to `dist/tft-squire-setup-<version>.exe`.

## Release an update

Bump `version` in `package.json`, then with a GitHub token in `GH_TOKEN`:

```
npm run release
```

This uploads the installer to a GitHub Release. Installed copies pick it up on next launch.

See [CLAUDE.md](CLAUDE.md) for the project structure and rules, and
[docs/project-overview.md](docs/project-overview.md) for the plan.
