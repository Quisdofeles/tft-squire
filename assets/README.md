# assets

Game images per set, written by `npm run harvest` (see "Harvest pipeline" in
[CLAUDE.md](../CLAUDE.md)). Files are named by id.

```
assets/
  set-XX/
    champions/icons/    square icons (PNG)
    champions/tiles/    shop tile art (WebP)
    champions/splash/   large splash art (WebP)
    traits/  items/  augments/   icons (PNG)
```

Paths in `data/sets/*/*.json` (`iconPath`, `tilePath`, `splashPath`) are relative to this folder.
The packaged app ships it as `resources/assets` (see `extraResources` in `electron-builder.yml`)
and the page loads them as `squire-asset://assets/<path>`.
