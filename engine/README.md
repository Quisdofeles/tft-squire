# engine (placeholder)

Future Python screen-reading engine for the Live Feed.

Plan:

- Takes screenshots of the game window and reads the board/shop/augments from the pixels.
- Talks to the Electron app over a local connection (e.g. a localhost socket); the main process
  relays results to the renderer through `window.squire`.
- Never reads game memory or game files, never uses Overwolf or the Riot API. Screenshots only.

Nothing is built yet.
