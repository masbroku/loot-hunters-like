import { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import type { RunEngine } from './sim';

const TILE = 40;

function makeScene(getEngine: () => RunEngine | null) {
  return class DungeonScene extends Phaser.Scene {
    private dyn!: Phaser.GameObjects.Graphics;
    private bg!: Phaser.GameObjects.Graphics;

    constructor() {
      super('dungeon');
    }

    create() {
      this.bg = this.add.graphics();
      this.dyn = this.add.graphics();
      this.drawStatic();
      const cam = this.cameras.main;
      cam.setBackgroundColor('#14110d');
    }

    drawStatic() {
      const g = this.bg;
      g.clear();
      const eng = getEngine();
      const cols = eng?.cols ?? 15;
      const rows = eng?.rows ?? 9;
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const dark = (x + y) % 2 === 0;
          g.fillStyle(dark ? 0x2a251e : 0x302a22, 1);
          g.fillRect(x * TILE, y * TILE, TILE, TILE);
          g.lineStyle(1, 0x1a1612, 0.5);
          g.strokeRect(x * TILE, y * TILE, TILE, TILE);
        }
      }
    }

    update() {
      const eng = getEngine();
      const g = this.dyn;
      g.clear();
      if (!eng) return;

      // labyrinth walls
      for (let y = 0; y < eng.rows; y++) {
        for (let x = 0; x < eng.cols; x++) {
          if (!eng.walls[y]?.[x]) continue;
          const wx = x * TILE, wy = y * TILE;
          g.fillStyle(0x4a4036, 1);
          g.fillRect(wx, wy, TILE, TILE);
          g.fillStyle(0x3a322a, 1);
          g.fillRect(wx + 3, wy + 3, TILE - 6, TILE - 6);
          g.fillStyle(0x5a4e40, 0.6);
          g.fillRect(wx + 6, wy + 6, 10, 6);
          g.fillStyle(0x2a241e, 1);
          g.fillRect(wx, wy + TILE - 4, TILE, 4);
        }
      }

      // fields
      for (const f of eng.fields) {
        g.fillStyle(0x7a4fa8, 0.22);
        g.fillCircle(f.x * TILE + TILE / 2, f.y * TILE + TILE / 2, f.radius * TILE + TILE / 2);
      }

      const drawUnit = (x: number, y: number, color: number, hp: number, maxHp: number, isHero: boolean) => {
        const px = x * TILE + 6;
        const py = y * TILE + 8;
        g.fillStyle(color, 1);
        g.fillRoundedRect(px, py, TILE - 12, TILE - 18, 4);
        // eyes for retro look
        g.fillStyle(0x111111, 1);
        g.fillRect(px + 7, py + 8, 3, 3);
        g.fillRect(px + TILE - 18, py + 8, 3, 3);
        // hp bar
        const w = TILE - 12;
        g.fillStyle(0x000000, 0.7);
        g.fillRect(px, py - 5, w, 4);
        g.fillStyle(isHero ? 0x5be06a : 0xe05b5b, 1);
        g.fillRect(px, py - 5, Math.max(0, (hp / maxHp) * w), 4);
        if (isHero && eng.hero.buffTicks > 0) {
          g.lineStyle(2, 0xffe27a, 0.9);
          g.strokeRoundedRect(px - 2, py - 2, TILE - 8, TILE - 14, 4);
        }
      };

      if (eng.hero) {
        drawUnit(eng.hero.x, eng.hero.y, 0x4fa3d8, eng.hero.hp, eng.hero.maxHp, true);
      }
      for (const e of eng.enemies) {
        if (e.hp <= 0) continue;
        drawUnit(e.x, e.y, e.color, e.hp, e.maxHp, false);
        if (e.tier === 'boss') {
          g.lineStyle(2, 0xffb347, 0.9);
          g.strokeRect(e.x * TILE + 2, e.y * TILE + 4, TILE - 4, TILE - 8);
        }
      }
    }
  };
}

export function PhaserGame({ getEngine }: { getEngine: () => RunEngine | null }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Phaser.Game | null>(null);
  const getEngineRef = useRef(getEngine);
  getEngineRef.current = getEngine;

  useEffect(() => {
    if (!hostRef.current) return;
    const Scene = makeScene(() => getEngineRef.current());
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: hostRef.current,
      width: 15 * TILE,
      height: 9 * TILE,
      backgroundColor: '#14110d',
      pixelArt: true,
      scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
      scene: [Scene],
    });
    gameRef.current = game;
    return () => {
      game.destroy(true);
      gameRef.current = null;
    };
  }, []);

  return <div ref={hostRef} className="phaser-host" />;
}
