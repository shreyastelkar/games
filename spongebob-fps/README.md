# SpongeBob: Defend the Formula!

A 3D first-person shooter set inside the Krusty Krab. You are SpongeBob, armed with
a bubble wand. Patrick fights alongside you. Plankton has cloned himself and is
storming the restaurant to steal the Krabby Patty Secret Formula from its pedestal
in the kitchen. Survive **5 waves** to win.

## Play

Open `index.html` in any browser (double-click it, or `open index.html`).
No server or internet needed — Three.js is bundled locally.

## Controls

| Input | Action |
|---|---|
| Mouse | Look around |
| W A S D | Move |
| Shift | Run |
| Click (hold) | Shoot bubbles |
| Esc | Pause |

## Rules

- Plankton clones swarm in from the front doors and side portholes.
- Most go for the formula — if one reaches the pedestal it drains the green
  **Secret Formula** bar. If it empties, you lose.
- Some hunt *you* instead. If your yellow bar empties, you lose.
- The formula slowly regenerates while no one is stealing it.
- Grab floating Krabby Patties to heal (+30 HP).
- Big dark-green clones are elites: 3 hits, spawn from wave 3.
- Patrick auto-fires stars at the nearest clone. He's ready. He's ready.

## Debug

Append `?test` to the URL to skip pointer lock and expose `window.__game`.
