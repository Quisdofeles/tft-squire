# assets

Game images (champion icons, splash art, trait/item/augment icons), organized per set:

```
assets/
  set-XX/
    champions/
    splash/
    traits/
    items/
    augments/
```

Paths in `data/sets/*/*.json` (`iconPath`, `splashPath`) are relative to this folder.
Harvesting scripts will live in `scripts/`. The packaged app ships this folder as
`resources/assets` (see `extraResources` in `electron-builder.yml`).
