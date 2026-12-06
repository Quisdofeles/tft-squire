# assets

Game images per set, written by the harvest script (removed for now; see "Game data and images" in
[CLAUDE.md](../CLAUDE.md)). Files are named by id.

```
assets/
  set-XX/
    champions/icons/    square icons (PNG)
    champions/tiles/    shop tile art (WebP)
    champions/splash/   large splash art (WebP)
    champions/planner-portraits/  in-game Team Planner portraits, 128px (WebP)
    champions/planner-cards/      in-game Team Planner card art, 256px (WebP)
    traits/  items/  augments/   icons (PNG)
```

Paths in `data/sets/*/*.json` (`iconPath`, `tilePath`, `splashPath`, `plannerPortraitPath`, `plannerSplashPath`) are relative to this folder.
The packaged app ships it as `resources/assets` (see `extraResources` in `electron-builder.yml`)
and the page loads them as `squire-asset://assets/<path>`.
