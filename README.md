# Loot Hunters-like (prototype)

Retro pixel dungeon crawler + auto-battle (with full manual toggle) + loot/sell
loop. Classless, 4 attributes (VIT/STR/DEX/INT), skills learned from dungeon
skillbooks, 6-slot run bag with in-dungeon equipment swaps.

Built with **Phaser 3 + React + TypeScript + Vite**. Purely client-side, saved
to `localStorage`, deployable to GitHub Pages.

## Play locally

```bash
npm install
npm run dev
```

## Deploy to GitHub Pages

1. Push this folder to a GitHub repo (branch `main`).
2. On GitHub: **Settings → Pages → Build and deployment → Source = GitHub Actions**.
3. The included workflow `.github/workflows/deploy.yml` builds `dist/` and
   deploys it. It sets `VITE_BASE=/<repo-name>/` automatically.

The deploy URL appears in the workflow run / Pages settings.

## Project layout

- `src/game/types.ts` — shared types
- `src/game/data.ts` — item bases, enemies, dungeons, skills, passives
- `src/game/sim.ts` — attributes/derived stats, item rolls, loot, tick-based run engine
- `src/game/PhaserGame.tsx` — Phaser canvas renderer
- `src/App.tsx` — town/run UI, bag, skill tree, save/load
- `src/styles.css` — pixel-ish dark theme

## Mechanics (v1)

- **VIT** HP + block; **STR** physical damage/armor; **DEX** speed/dodge/crit;
  **INT** mana/magic/heal. Soft-cap diminishing returns after 40.
- Auto-battle default; toggle **Manual** for full control (WASD/arrows + Space +
  1–4 skills).
- Skills come from **skillbooks** (consumed on learn), 4-slot loadout.
- Loot: 7 slots, 5 rarities, affixes; 6-slot run bag; death cuts the haul.
- In-run `[Equip]` swaps the old piece into the bag.

Design docs: `../loot-hunters-re/design/design-v1.md`.
