import {
  DUNGEONS, ENEMIES, ITEM_BASES, RARITIES, RARITY_AFFIX_COUNT,
  RARITY_MULT, RARITY_VALUE, SKILLS, TREE_MAP, TREE_NODES, dungeonForDepth, xpForLevel,
} from './data';
import type {
  Affix, AttrKey, BonusKey, DerivedStats, DungeonDef, EnemyDef, Item, ItemBase,
  ManualInput, PlayerData, Rarity, RunEntityState, RunSnapshot, Slot,
} from './types';

// ---------------- RNG (deterministic-friendly) ----------------
export type RNG = () => number;
export function makeRng(seed = Date.now()): RNG {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const randInt = (rng: RNG, a: number, b: number) => a + Math.floor(rng() * (b - a + 1));
const pick = <T,>(rng: RNG, arr: T[]): T => arr[Math.floor(rng() * arr.length)];

// ---------------- Attributes / derived stats ----------------
export const ATTRS: AttrKey[] = ['vit', 'str', 'dex', 'int'];

export function softcap(n: number): number {
  if (n <= 40) return n;
  return 40 + Math.pow(n - 40, 0.75);
}

export function makeDefaultPlayer(): PlayerData {
  return {
    level: 1, xp: 0, gold: 120, potions: 3, attrPoints: 0,
    spent: { vit: 0, str: 0, dex: 0, int: 0 },
    learnedSkills: [],
    loadout: [],
    treeNodes: [],
    equipment: makeStarterGear(),
    stash: [],
    bestDepth: 1,
    checkpoints: [1],
    kills: 0,
  };
}

export interface TreeEffects {
  hpPct: number; block: number; physPct: number; crit: number; dodge: number;
  manaPct: number; magicPct: number; haste: number; lifeOnKill: number; armor: number;
}

export function treeEffects(player: PlayerData): TreeEffects {
  const e: TreeEffects = {
    hpPct: 0, block: 0, physPct: 0, crit: 0, dodge: 0, manaPct: 0, magicPct: 0,
    haste: 0, lifeOnKill: 0, armor: 0,
  };
  for (const id of player.treeNodes) {
    const n = TREE_MAP[id];
    if (!n) continue;
    for (const [k, v] of Object.entries(n.effect)) (e as any)[k] = ((e as any)[k] ?? 0) + v;
  }
  return e;
}

export function baseAttr(player: PlayerData, key: AttrKey): number {
  return 5 + (player.spent[key] ?? 0);
}

export function deriveStats(player: PlayerData): DerivedStats {
  const te = treeEffects(player);

  // sum item contributions
  const attrs: Record<AttrKey, number> = { vit: 0, str: 0, dex: 0, int: 0 };
  const b: Record<string, number> = {
    hp: 0, mana: 0, armor: 0, magicArmor: 0, damage: 0, crit: 0, critMult: 0,
    dodge: 0, lifeOnKill: 0, magic: 0,
  };
  let weaponDamage = 0;
  let weaponCrit = 0;
  let weaponCritMult = 1;
  let weaponEvery = 2;
  let weaponRange = 1;
  let weaponAttr: AttrKey = 'str';
  let hasWeapon = false;

  for (const slot of Object.keys(player.equipment) as Slot[]) {
    const it = player.equipment[slot];
    if (!it || it.kind !== 'gear') continue;
    for (const k of ATTRS) attrs[k] += it.attrs[k] ?? 0;
    for (const [k, v] of Object.entries(it.bonuses)) b[k] = (b[k] ?? 0) + (v ?? 0);
    const base = it.base;
    if (!base) continue;
    b.armor += base.armor ?? 0;
    b.hp += base.hp ?? 0;
    b.mana += base.mana ?? 0;
    b.magicArmor += base.magicArmor ?? 0;
    b.dodge += base.dodge ?? 0;
    b.magic += base.magic ?? 0;
    if (slot !== 'weapon') b.damage += base.damage ?? 0;
    if (slot === 'weapon') {
      hasWeapon = true;
      weaponDamage = base.damage ?? 0;
      weaponCrit = base.crit ?? 0;
      weaponCritMult = base.critMult ?? 1;
      weaponEvery = base.attackEvery ?? 2;
      weaponAttr = base.attr ?? 'str';
      weaponRange = base.range ?? 1;
    }
  }

  const vit = baseAttr(player, 'vit') + attrs.vit;
  const str = baseAttr(player, 'str') + attrs.str;
  const dex = baseAttr(player, 'dex') + attrs.dex;
  const int = baseAttr(player, 'int') + attrs.int;

  const eVit = softcap(vit), eStr = softcap(str), eDex = softcap(dex), eInt = softcap(int);

  let maxHp = 50 + 6 * eVit + 2 * eStr + 1 * eInt + b.hp;
  maxHp = Math.round(maxHp * (1 + te.hpPct));
  let maxMana = 100 + 5 * eInt + b.mana;
  maxMana = Math.round(maxMana * (1 + te.manaPct));

  const magicMult = (1 + 0.04 * eInt) * (1 + te.magicPct);
  const attackDamage = Math.max(1, Math.round(
    (hasWeapon ? weaponDamage : 4) + 0.8 * eStr + b.damage + b.magic * 0,
  ));

  const armor = Math.round(0.5 * eStr + b.armor + te.armor);
  const magicArmor = Math.round(0.7 * eInt + b.magicArmor + te.armor);

  const blockChance = Math.min(0.45, 0.02 * eVit + te.block + b.dodge * 0);
  const dodge = Math.min(0.5, (0.006 * eDex + b.dodge + te.dodge) * 1.0);
  const critChance = Math.min(0.6, weaponCrit + b.crit + 0.003 * eDex + te.crit);
  const critMult = weaponCritMult + b.critMult;

  const haste = 1 + 0.012 * eDex + te.haste;
  const attackEvery = Math.max(0.5, weaponEvery / haste);
  const moveEvery = Math.max(0.35, 1 / (1 + 0.015 * eDex)); // ticks between moves
  const castSpeed = 1 + 0.01 * eDex + te.haste;

  return {
    maxHp, maxMana, attackDamage, magicMult, armor, magicArmor, blockChance, dodge,
    critChance, critMult, attackEvery, moveEvery, castSpeed,
    weaponRange, weaponAttr, moveSpeed: 1,
  };
}

export function totalAttrs(player: PlayerData): Record<AttrKey, number> {
  const out = { vit: 5, str: 5, dex: 5, int: 5 };
  for (const k of ATTRS) out[k] += player.spent[k] ?? 0;
  return out;
}

// ---------------- Item generation ----------------
const uid = () => Math.random().toString(36).slice(2, 10);

export function rollRarity(depth: number, rng: RNG): Rarity {
  const w: [Rarity, number][] = [
    ['common', Math.max(2, 30 - depth * 2)],
    ['magic', 30],
    ['rare', 10 + depth * 1.5],
    ['epic', Math.max(0, depth - 2) * 1.2],
    ['legendary', Math.max(0, depth - 5) * 0.34],
  ];
  let total = w.reduce((a, [, v]) => a + v, 0);
  let r = rng() * total;
  for (const [k, v] of w) { r -= v; if (r <= 0) return k; }
  return 'common';
}

const AFFIX_ATTR_POOL: AttrKey[] = ['vit', 'str', 'dex', 'int'];
const AFFIX_BONUS_POOL: BonusKey[] = ['hp', 'mana', 'armor', 'magicArmor', 'damage', 'crit', 'critMult', 'dodge'];

function rollAffix(rng: RNG, depth: number): Affix {
  const scale = 1 + depth * 0.12;
  if (rng() < 0.45) {
    const k = pick(rng, AFFIX_ATTR_POOL);
    return { key: k, value: randInt(rng, 1, Math.max(1, Math.round(2 * scale))) };
  }
  const k = pick(rng, AFFIX_BONUS_POOL);
  switch (k) {
    case 'hp': return { key: k, value: randInt(rng, 5, Math.max(6, Math.round(14 * scale))) };
    case 'mana': return { key: k, value: randInt(rng, 5, Math.max(6, Math.round(12 * scale))) };
    case 'armor': case 'magicArmor': return { key: k, value: randInt(rng, 1, Math.max(1, Math.round(3 * scale))) };
    case 'damage': return { key: k, value: randInt(rng, 1, Math.max(1, Math.round(3 * scale))) };
    case 'crit': return { key: k, value: Math.round(randInt(rng, 1, 4) * 0.01 * 100) / 100 };
    case 'critMult': return { key: k, value: Math.round(randInt(rng, 5, 15) * 0.01 * 100) / 100 };
    case 'dodge': return { key: k, value: Math.round(randInt(rng, 1, 3) * 0.01 * 100) / 100 };
    default: return { key: 'hp', value: 5 };
  }
}

function baseEligible(depth: number, bases: ItemBase[]): ItemBase[] {
  const ok = bases.filter((b) => b.minDepth <= depth);
  return ok.length ? ok : bases.slice(0, 5);
}

export function computePower(item: Item): number {
  if (item.kind === 'skillbook') return 15 + item.floor * 3;
  let p = 0;
  const a = item.attrs;
  p += (a.vit ?? 0) * 6 + (a.str ?? 0) * 4 + (a.dex ?? 0) * 5 + (a.int ?? 0) * 5;
  const b = item.bonuses;
  p += (b.hp ?? 0) * 1 + (b.mana ?? 0) * 0.6 + (b.armor ?? 0) * 3 + (b.magicArmor ?? 0) * 3
    + (b.damage ?? 0) * 4 + (b.crit ?? 0) * 400 + (b.critMult ?? 0) * 60
    + (b.dodge ?? 0) * 600;
  if (item.base) {
    p += (item.base.damage ?? 0) * 4 + (item.base.armor ?? 0) * 3
      + (item.base.hp ?? 0) + (item.base.mana ?? 0) * 0.5
      + (item.base.crit ?? 0) * 400 + (item.base.critMult ?? 0) * 60;
  }
  return Math.max(1, Math.round(p * RARITY_MULT[item.rarity]));
}

export function makeItem(base: ItemBase, depth: number, rarity: Rarity, rng: RNG): Item {
  const count = RARITY_AFFIX_COUNT[rarity];
  const affixes: Affix[] = [];
  for (let i = 0; i < count; i++) affixes.push(rollAffix(rng, depth));
  const attrs: Partial<Record<AttrKey, number>> = {};
  const bonuses: Partial<Record<BonusKey, number>> = {};
  for (const a of affixes) {
    if ((ATTRS as string[]).includes(a.key)) {
      const k = a.key as AttrKey;
      attrs[k] = (attrs[k] ?? 0) + a.value;
    } else {
      const k = a.key as BonusKey;
      bonuses[k] = (bonuses[k] ?? 0) + a.value;
    }
  }
  const item: Item = {
    uid: uid(), kind: 'gear', baseId: base.id, name: base.name, slot: base.slot,
    rarity, power: 0, floor: depth, attrs, bonuses, affixes, base,
  };
  item.power = computePower(item);
  return item;
}

export function makeStarterGear(): Partial<Record<Slot, Item>> {
  const rng = makeRng(1337);
  const eq: Partial<Record<Slot, Item>> = {};
  for (const id of ['rusty_blade', 'cloth_hood', 'leather_tunic', 'leather_boots']) {
    const base = ITEM_BASES.find((b) => b.id === id);
    if (!base) continue;
    const it = makeItem(base, 1, 'common', rng);
    eq[base.slot] = it;
  }
  return eq;
}

export function rollGear(depth: number, rng: RNG, slot?: Slot): Item {
  const bases = baseEligible(depth, ITEM_BASES).filter((b) => !slot || b.slot === slot);
  const base = pick(rng, bases.length ? bases : ITEM_BASES);
  const rarity = rollRarity(depth, rng);
  return makeItem(base, depth, rarity, rng);
}

export interface BookPoolEntry { type: 'skill' | 'node'; id: string; }

export function rollSkillbook(depth: number, pool: BookPoolEntry[], rng: RNG): Item | null {
  if (!pool.length) return null;
  const entry = pick(rng, pool);
  if (entry.type === 'skill') {
    const s = SKILLS[entry.id];
    if (!s) return null;
    return {
      uid: uid(), kind: 'skillbook', baseId: 'skillbook', name: `Skillbook: ${s.name}`,
      rarity: 'rare', power: 20 + depth * 2, floor: depth, attrs: {}, bonuses: {},
      affixes: [], skillId: entry.id,
    };
  }
  const n = TREE_MAP[entry.id];
  if (!n) return null;
  return {
    uid: uid(), kind: 'skillbook', baseId: 'skillbook', name: `Tome: ${n.name}`,
    rarity: 'epic', power: 24 + depth * 2, floor: depth, attrs: {}, bonuses: {},
    affixes: [], treeNodeId: entry.id,
  };
}

export interface LootResult {
  items: Item[];       // non-common gear/skillbooks kept (max 6)
  gold: number;
  convertedGold: number;
  convertedCount: number;
}

export function rollLoot(depth: number, unlearned: BookPoolEntry[], rng: RNG, bonusPity = 0): LootResult {
  const weights = [30, 30, 30, 10];
  let total = 100;
  let r = rng() * total;
  let count = 1;
  for (let i = 0; i < weights.length; i++) { r -= weights[i]; if (r <= 0) { count = i + 1; break; } }

  const kept: Item[] = [];
  let convertedGold = 0;
  let convertedCount = 0;

  for (let i = 0; i < count; i++) {
    // chance for a skillbook
    if (unlearned.length && rng() < 0.18 + bonusPity) {
      const book = rollSkillbook(depth, unlearned, rng);
      if (book) { kept.push(book); continue; }
    }
    const it = rollGear(depth, rng);
    if (it.rarity === 'common') {
      convertedGold += Math.max(1, Math.round((1 + (RARITY_AFFIX_COUNT[it.rarity] ?? 0)) * 3));
      convertedCount++;
    } else {
      kept.push(it);
    }
  }
  kept.sort((a, b) => b.power - a.power);
  const maxKeep = 6;
  while (kept.length > maxKeep) {
    const junk = kept.pop()!;
    convertedGold += Math.max(1, Math.round(2 * RARITY_VALUE[junk.rarity]));
    convertedCount++;
  }
  if (kept.length === 0) kept.push(rollGear(depth, rng));

  const gold = Math.round(20 + depth * 12 + rng() * depth * 6) + convertedGold;
  return { items: kept, gold, convertedGold, convertedCount };
}

export function sellValue(item: Item): number {
  if (item.kind === 'skillbook') return 10 + item.floor * 2;
  return Math.max(1, Math.round(item.power * 0.35 + RARITY_VALUE[item.rarity] * 4));
}

// ---------------- Run engine ----------------
const COLS = 15;
const ROWS = 9;
const TICK_MS = 120;
const MAX_BAG = 6;

export interface Fighter {
  id: string; name: string; kind: 'hero' | 'enemy';
  x: number; y: number; hp: number; maxHp: number; mana: number; maxMana: number;
  moveCd: number; attackCd: number;
  def?: EnemyDef; tier?: string; color: number;
  armor: number; magicArmor: number; resist: { physical: number; magic: number };
  attackDamage: number; attackEvery: number; range: number;
  cooldowns: Record<string, number>;
  buffTicks: number;
}

interface Field { x: number; y: number; radius: number; dmg: number; ticksLeft: number; every: number; cd: number; }

export type RunEvent =
  | { type: 'floorCleared'; depth: number; floor: number }
  | { type: 'dead'; depth: number; floor: number; cut: number }
  | { type: 'log'; text: string };

export interface RunResult {
  snapshot: RunSnapshot;
  events: RunEvent[];
}

function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

export function depthHp(depth: number): number { return 30 * Math.pow(1.15, Math.max(0, depth - 1)); }
export function depthDmg(depth: number): number { return 2.6 * Math.pow(1.12, Math.max(0, depth - 1)); }

export function generateMaze(cols: number, rows: number, rng: RNG): boolean[][] {
  // true = wall. Recursive-backtracker on odd cells, then knock a few extra openings.
  const g: boolean[][] = Array.from({ length: rows }, () => Array(cols).fill(true));
  const cellW = Math.max(1, Math.floor((cols - 1) / 2));
  const cellH = Math.max(1, Math.floor((rows - 1) / 2));
  const visited = Array.from({ length: cellH }, () => Array(cellW).fill(false));
  const carve = (cx: number, cy: number) => { g[1 + cy * 2][1 + cx * 2] = false; };
  carve(0, 0);
  visited[0][0] = true;
  const stack: [number, number][] = [[0, 0]];
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const order = [...dirs].sort(() => rng() - 0.5);
    let moved = false;
    for (const [dx, dy] of order) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= cellW || ny >= cellH || visited[ny][nx]) continue;
      visited[ny][nx] = true;
      const x1 = 1 + cx * 2, y1 = 1 + cy * 2;
      const x2 = 1 + nx * 2, y2 = 1 + ny * 2;
      g[y1][x1] = false; g[y2][x2] = false;
      g[(y1 + y2) / 2][(x1 + x2) / 2] = false;
      stack.push([nx, ny]);
      moved = true;
      break;
    }
    if (!moved) stack.pop();
  }
  // extra openings for loops (less dead-endy combat)
  for (let i = 0; i < 5; i++) {
    const x = 1 + Math.floor(rng() * (cols - 2));
    const y = 1 + Math.floor(rng() * (rows - 2));
    g[y][x] = false;
  }
  return g;
}

export const BOSS_EVERY = 6;

export function generateArena(cols: number, rows: number): boolean[][] {
  const g: boolean[][] = Array.from({ length: rows }, () => Array(cols).fill(false));
  for (let x = 0; x < cols; x++) { g[0][x] = true; g[rows - 1][x] = true; }
  for (let y = 0; y < rows; y++) { g[y][0] = true; g[y][cols - 1] = true; }
  // a few pillars for cover
  const pillars: [number, number][] = [
    [Math.floor(cols * 0.35), Math.floor(rows * 0.35)],
    [Math.floor(cols * 0.65), Math.floor(rows * 0.35)],
    [Math.floor(cols * 0.35), Math.floor(rows * 0.65)],
    [Math.floor(cols * 0.65), Math.floor(rows * 0.65)],
  ];
  for (const [x, y] of pillars) if (x > 1 && y > 1 && x < cols - 2 && y < rows - 2) g[y][x] = true;
  return g;
}

export class RunEngine {
  player: PlayerData;
  stats: DerivedStats;
  depth: number;
  floor: number;
  cols = COLS;
  rows = ROWS;
  hero!: Fighter;
  enemies: Fighter[] = [];
  fields: Field[] = [];
  tick = 0;
  mode: 'auto' | 'manual' = 'auto';
  paused = false;
  log: string[] = [];
  bag: Item[] = [];
  goldFound = 0;
  floorCleared = false;
  dead = false;
  lastLoot: Item[] = [];
  floorsClearedCount = 0;
  runXp = 0;
  pendingLevelUp: { from: number; to: number } | null = null;
  events: RunEvent[] = [];
  rng: RNG;
  walls: boolean[][] = [];
  gate = { x: 1, y: 1 };
  teleport: { x: number; y: number } | null = null;
  safeZone: { x: number; y: number } | null = null;
  huntMode = false;
  safeZoneOpen = false;
  safeZoneTriggered = false;

  constructor(player: PlayerData, depth: number, rng: RNG = makeRng()) {
    this.player = player;
    this.stats = deriveStats(player);
    this.depth = depth;
    this.floor = depth;
    this.rng = rng;
    this.hero = {
      id: 'hero', name: 'Hero', kind: 'hero', x: 1, y: 1,
      hp: this.stats.maxHp, maxHp: this.stats.maxHp, mana: this.stats.maxMana, maxMana: this.stats.maxMana,
      moveCd: 0, attackCd: 0, color: 0x7fd6ff, armor: this.stats.armor, magicArmor: this.stats.magicArmor,
      resist: { physical: 0, magic: 0 }, attackDamage: this.stats.attackDamage,
      attackEvery: this.stats.attackEvery, range: this.stats.weaponRange,
      cooldowns: {}, buffTicks: 0,
    };
    this.spawnFloor();
  }

  isBossFloor(): boolean {
    return this.floor % BOSS_EVERY === 0;
  }

  floorUnlocked(): boolean {
    return !this.isBossFloor() || this.floorCleared;
  }

  lineOfSight(x0: number, y0: number, x1: number, y1: number): boolean {
    let dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    let x = x0, y = y0;
    let guard = 0;
    while (guard++ < 100) {
      if (x === x1 && y === y1) return true;
      if (!(x === x0 && y === y0) && this.walls[y]?.[x]) return false;
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; x += sx; }
      if (e2 < dx) { err += dx; y += sy; }
    }
    return false;
  }

  canHit(x0: number, y0: number, x1: number, y1: number, range: number): boolean {
    return dist(x0, y0, x1, y1) <= range && this.lineOfSight(x0, y0, x1, y1);
  }

  spawnFloor() {
    this.enemies = [];
    this.floorCleared = false;
    this.huntMode = false;
    this.safeZoneOpen = false;
    this.safeZoneTriggered = false;
    this.teleport = null;
    this.safeZone = null;
    const def = dungeonForDepth(this.depth);
    const bossFloor = this.isBossFloor();
    const safeFloor = this.floor > 1 && this.floor % 6 === 1;
    this.walls = (bossFloor || safeFloor) ? generateArena(COLS, ROWS) : generateMaze(COLS, ROWS, this.rng);

    // collect open tiles (excluding hero)
    const open: [number, number][] = [];
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        if (this.walls[y][x]) continue;
        if (x === this.hero.x && y === this.hero.y) continue;
        open.push([x, y]);
      }
    }
    const k = (x: number, y: number) => `${x},${y}`;
    const used = new Set<string>([k(this.hero.x, this.hero.y)]);
    const takeSpot = (): [number, number] => {
      // prefer tiles away from the hero
      const candidates = open.filter(([x, y]) => !used.has(k(x, y)));
      candidates.sort((a, b) => dist(b[0], b[1], this.hero.x, this.hero.y) - dist(a[0], a[1], this.hero.x, this.hero.y));
      // pick randomly among the farthest half
      const pool = candidates.slice(0, Math.max(1, Math.ceil(candidates.length / 2)));
      const t = pool.length ? pool[Math.floor(this.rng() * pool.length)] : (open[0] ?? [this.hero.x, this.hero.y]);
      used.add(k(t[0], t[1]));
      return t;
    };

    // gate: farthest open tile from hero
    let gateTile: [number, number] = open[0] ?? [this.hero.x, this.hero.y];
    let bestD = -1;
    for (const t of open) {
      const d = dist(t[0], t[1], this.hero.x, this.hero.y);
      if (d > bestD) { bestD = d; gateTile = t; }
    }
    this.gate = { x: gateTile[0], y: gateTile[1] };
    used.add(k(gateTile[0], gateTile[1]));

    // boss floors: solo boss in an open arena; safe floors: empty room, no maze; normal: mobs
    if (bossFloor) {
      const bossSpot = takeSpot();
      this.enemies.push(this.makeEnemy(def.boss, bossSpot[0], bossSpot[1], 0));
    } else if (!safeFloor) {
      const num = Math.min(6, 2 + Math.floor(this.depth / 3));
      for (let i = 0; i < num; i++) {
        const id = pick(this.rng, def.mobs);
        const [sx, sy] = takeSpot();
        this.enemies.push(this.makeEnemy(id, sx, sy, i));
      }
    }

    if (safeFloor) {
      // arriving from the boss gate drops you straight into the safe zone
      this.floorCleared = true;
      this.safeZone = { x: this.hero.x, y: this.hero.y };
      this.safeZoneTriggered = true;
      this.safeZoneOpen = true;
      this.paused = true;
      if (!this.player.checkpoints) this.player.checkpoints = [1];
      if (!this.player.checkpoints.includes(this.depth + 1)) {
        this.player.checkpoints.push(this.depth + 1);
        this.player.checkpoints.sort((a, b) => a - b);
        this.addLog(`Teleport unlocked: depth ${this.depth + 1} (floor after the safe zone).`);
      }
      this.addLog('Safe zone reached. Rest and trade here.');
    }
  }

  makeEnemy(id: string, x: number, y: number, i: number): Fighter {
    const def = ENEMIES[id] ?? ENEMIES.rat;
    const earlyBoss = def.tier === 'boss' && this.depth <= 2;
    const tierHp = def.tier === 'boss' ? (earlyBoss ? 1.5 : 2.1) : def.tier === 'elite' ? 1.35 : 1;
    const tierDpt = def.tier === 'boss' ? (earlyBoss ? 1.1 : 1.55) : def.tier === 'elite' ? 1.15 : 1;
    const roleDur = def.role === 'tanque' ? 1.6 : def.role === 'bruto' ? 1.25 : def.role === 'combatente' ? 1 : 0.85;
    const hp = Math.round(depthHp(this.depth) * tierHp * roleDur * (0.85 + this.rng() * 0.3));
    return {
      id: `e${i}`, name: def.name, kind: 'enemy', x, y,
      hp, maxHp: hp, mana: 0, maxMana: 0,
      moveCd: randInt(this.rng, 0, 2), attackCd: randInt(this.rng, 0, 2),
      def, tier: def.tier, color: def.color, armor: (tierHp - 1) * 8 + 1,
      magicArmor: (tierHp - 1) * 8 + 1,
      resist: { physical: def.resist.physical, magic: def.resist.magic },
      attackDamage: Math.round(depthDmg(this.depth) * tierDpt),
      attackEvery: def.attackEvery, range: def.attackMode === 'ranged' ? 5 : 1,
      cooldowns: {}, buffTicks: 0,
    };
  }

  addLog(text: string) {
    this.log.push(text);
    if (this.log.length > 8) this.log.shift();
    this.events.push({ type: 'log', text });
  }

  nearestEnemy(x = this.hero.x, y = this.hero.y): Fighter | null {
    let best: Fighter | null = null; let bd = Infinity;
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      const d = dist(x, y, e.x, e.y);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  isOpen(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.cols && y < this.rows && !this.walls[y][x];
  }

  occupy(x: number, y: number): boolean {
    if (!this.isOpen(x, y)) return true;
    if (this.hero.x === x && this.hero.y === y) return true;
    return this.enemies.some((e) => e.hp > 0 && e.x === x && e.y === y);
  }

  // BFS: first step from (sx,sy) toward (tx,ty), or null if unreachable.
  nextStep(sx: number, sy: number, tx: number, ty: number): [number, number] | null {
    if (sx === tx && sy === ty) return null;
    const key = (x: number, y: number) => `${x},${y}`;
    const first = new Map<string, [number, number]>();
    first.set(key(sx, sy), [0, 0]);
    const q: [number, number][] = [[sx, sy]];
    const dirs: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let head = 0;
    while (head < q.length) {
      const [x, y] = q[head++];
      if (x === tx && y === ty) {
        const f = first.get(key(x, y))!;
        return f[0] || f[1] ? f : null;
      }
      for (const [dx, dy] of dirs) {
        const nx = x + dx, ny = y + dy;
        if (!this.isOpen(nx, ny)) continue;
        const k = key(nx, ny);
        if (first.has(k)) continue;
        const f: [number, number] = (x === sx && y === sy) ? [dx, dy] : first.get(key(x, y))!;
        first.set(k, f);
        q.push([nx, ny]);
      }
    }
    return null;
  }

  moveHero(dx: number, dy: number) {
    const nx = this.hero.x + dx, ny = this.hero.y + dy;
    if (!this.occupy(nx, ny)) { this.hero.x = nx; this.hero.y = ny; }
  }

  moveEnemy(e: Fighter, tx: number, ty: number) {
    const step = this.nextStep(e.x, e.y, tx, ty);
    if (!step) return;
    const nx = e.x + step[0], ny = e.y + step[1];
    if (!this.isOpen(nx, ny)) return;
    if (this.enemies.some((o) => o !== e && o.hp > 0 && o.x === nx && o.y === ny)) return;
    if (this.hero.x === nx && this.hero.y === ny) return;
    e.x = nx; e.y = ny;
  }

  heroAttack(target: Fighter, skillId?: string) {
    const st = this.stats;
    if (skillId) {
      const s = SKILLS[skillId];
      let dmg = 0;
      if (s.kind === 'heal') {
        const amount = Math.round((s.base + s.scale * this.player.level) * st.magicMult);
        this.hero.hp = Math.min(this.hero.maxHp, this.hero.hp + amount);
        this.addLog(`Mend Wounds heals ${amount} HP`);
        return;
      }
      if (s.kind === 'buff') {
        this.hero.buffTicks = s.buffTicks ?? 16;
        this.addLog(`Aegis raises your guard`);
        return;
      }
      if (s.kind === 'blink') {
        const n = this.nearestEnemy();
        if (n) {
          const dx = Math.sign(this.hero.x - n.x), dy = Math.sign(this.hero.y - n.y);
          for (let i = 0; i < (s.range || 3); i++) this.moveHero(dx, dy);
        }
        return;
      }
      if (s.kind === 'field') {
        const t = target;
        this.fields.push({ x: t.x, y: t.y, radius: s.radius ?? 1, dmg: Math.round((s.base + s.scale * this.player.level) * st.magicMult), ticksLeft: s.fieldTicks ?? 20, every: s.fieldEvery ?? 4, cd: 0 });
        return;
      }
      const raw = (s.base + s.scale * this.player.level) * (s.dmgType === 'physical' ? 1 : st.magicMult);
      const targets = this.skillTargets(s, target);
      for (const t of targets) {
        dmg = Math.max(1, Math.round(raw * (1 - (t.resist[s.dmgType === 'physical' ? 'physical' : 'magic'] ?? 0) / 100)));
        this.hurtEnemy(t, dmg);
      }
      if (s.id === 'drain' && target) {
        const healed = Math.round(dmg * 0.35);
        this.hero.hp = Math.min(this.hero.maxHp, this.hero.hp + healed);
      }
      return;
    }
    // basic attack
    let raw = st.attackDamage;
    const crit = this.rng() < st.critChance;
    let dmg = Math.max(1, Math.round(raw - target.armor * 0.5));
    dmg = Math.max(1, Math.round(dmg * (1 - (target.resist.physical ?? 0) / 100)));
    if (crit) dmg = Math.max(1, Math.round(dmg * st.critMult));
    this.hurtEnemy(target, dmg, crit);
  }

  skillTargets(s: (typeof SKILLS)[string], target: Fighter): Fighter[] {
    if (s.shape === 'adjacent') return this.enemies.filter((e) => e.hp > 0 && dist(this.hero.x, this.hero.y, e.x, e.y) <= 1);
    if (s.shape === 'radius') return this.enemies.filter((e) => e.hp > 0 && dist(this.hero.x, this.hero.y, e.x, e.y) <= (s.radius ?? 1));
    return [target];
  }

  hurtEnemy(t: Fighter, dmg: number, crit = false) {
    t.hp -= dmg;
    if (crit) this.addLog(`CRIT ${t.name} for ${dmg}`);
    if (t.hp <= 0) {
      t.hp = 0;
      this.player.kills += 1;
      if (t.tier === 'boss') this.addLog(`${t.name} falls!`);
      // life on kill
      const lok = (this.player.treeNodes.includes('lifesteal') ? 2 : 0);
      if (lok) this.hero.hp = Math.min(this.hero.maxHp, this.hero.hp + lok);
      if (this.enemies.every((e) => e.hp <= 0)) this.onFloorCleared();
    }
  }

  onFloorCleared() {
    if (this.floorCleared) return;
    this.floorCleared = true;
    const loot = rollLoot(this.depth, this.unlearnedBooks(), this.rng, 0);
    this.lastLoot = loot.items;
    this.floorsClearedCount += 1;
    const xpGain = 25 + this.depth * 6;
    this.runXp += xpGain;
    const beforeLevel = this.player.level;
    gainXp(this.player, xpGain);
    if (this.player.level > beforeLevel && !this.pendingLevelUp) {
      this.pendingLevelUp = { from: beforeLevel, to: this.player.level };
    }
    this.goldFound += loot.gold;
    const space = MAX_BAG - this.bag.length;
    const taken = loot.items.slice(0, Math.max(0, space));
    this.bag.push(...taken);
    // items that didn't fit convert to gold
    for (const it of loot.items.slice(taken.length)) {
      this.goldFound += Math.round(sellValue(it) * 0.5);
    }
    this.events.push({ type: 'floorCleared', depth: this.depth, floor: this.floor });
    this.addLog(`Floor cleared: +${loot.gold} gold`);
  }

  descend() {
    if (!this.floorCleared || this.dead) return;
    this.floor += 1;
    this.depth += 1;
    this.floorCleared = false;
    this.lastLoot = [];
    this.fields = [];
    this.hero.x = 1;
    this.hero.y = 1;
    // small breather heal
    this.hero.hp = Math.min(this.hero.maxHp, this.hero.hp + Math.round(this.hero.maxHp * 0.12));
    this.hero.mana = Math.min(this.hero.maxMana, this.hero.mana + Math.round(this.hero.maxMana * 0.2));
    this.spawnFloor();
  }

  refreshStats() {
    this.stats = deriveStats(this.player);
    this.hero.maxHp = this.stats.maxHp;
    this.hero.maxMana = this.stats.maxMana;
    this.hero.armor = this.stats.armor;
    this.hero.magicArmor = this.stats.magicArmor;
    this.hero.attackDamage = this.stats.attackDamage;
    this.hero.attackEvery = this.stats.attackEvery;
    this.hero.range = this.stats.weaponRange;
    this.hero.hp = Math.min(this.hero.hp, this.hero.maxHp);
    this.hero.mana = Math.min(this.hero.mana, this.hero.maxMana);
  }

  unlearnedBooks(): BookPoolEntry[] {
    const learned = new Set(this.player.learnedSkills);
    const owned = new Set(this.player.treeNodes);
    const pool: BookPoolEntry[] = Object.keys(SKILLS)
      .filter((id) => !learned.has(id))
      .map((id) => ({ type: 'skill' as const, id }));
    for (const n of TREE_NODES) {
      if (owned.has(n.id)) continue;
      if (n.requires && !owned.has(n.requires)) continue;
      pool.push({ type: 'node', id: n.id });
    }
    return pool;
  }

  enemyAttack(e: Fighter) {
    const st = this.stats;
    // dodge
    if (this.rng() < st.dodge) { this.addLog(`Dodge ${e.name}`); return; }
    let raw = e.attackDamage;
    if (e.def?.damageType === 'physical' && this.rng() < st.blockChance) {
      raw *= 0.5;
      this.addLog(`Blocked ${e.name}`);
    }
    const K = 2.5 * depthDmg(this.depth) + 5;
    const magic = e.def?.damageType === 'magic';
    const armor = magic ? this.hero.magicArmor : this.hero.armor;
    const red = Math.min(0.8, armor / (armor + K));
    let dmg = Math.max(1, Math.round(raw * (1 - red)));
    if (this.hero.buffTicks > 0) dmg = Math.max(1, Math.round(dmg * 0.8));
    this.hero.hp -= dmg;
    if (this.hero.hp <= 0) {
      this.hero.hp = 0;
      this.dead = true;
      const cut = Math.min(500, Math.min(3, this.floor) * 20 + Math.round(this.depth * 12));
      this.bag = [];
      this.goldFound = Math.max(0, this.goldFound - cut);
      this.events.push({ type: 'dead', depth: this.depth, floor: this.floor, cut });
      this.addLog(`You fell! Lost ${cut} gold.`);
    } else {
      this.addLog(`${e.name} hits for ${dmg}`);
    }
  }

  tickHero(input: ManualInput) {
    const h = this.hero;
    const st = this.stats;

    // cooldowns
    if (h.moveCd > 0) h.moveCd -= 1;
    if (h.attackCd > 0) h.attackCd -= 1;
    if (h.buffTicks > 0) h.buffTicks -= 1;
    for (const id of Object.keys(h.cooldowns)) {
      if (h.cooldowns[id] > 0) h.cooldowns[id] -= 1;
    }
    // mana regen
    h.mana = Math.min(h.maxMana, h.mana + 0.6 + 0.02 * softcap(baseAttr(this.player, 'int') + 0));

    const weaponReady = Math.floor(h.attackCd) <= 0;
    const moveReady = h.moveCd <= 0;

    const useSkill = (id: string, target: Fighter): boolean => {
      const s = SKILLS[id];
      if (!s) return false;
      if ((h.cooldowns[id] ?? 0) > 0) return false;
      if (h.mana < s.manaCost) return false;
      if (s.kind === 'heal' || s.kind === 'buff' || s.kind === 'blink' || s.kind === 'field' || s.kind === 'damage') {
        // range + line-of-sight check (attacks cannot pass walls)
        if ((s.kind === 'damage' || s.kind === 'field') && !this.canHit(h.x, h.y, target.x, target.y, s.range)) return false;
        h.mana -= s.manaCost;
        h.cooldowns[id] = Math.max(1, s.cooldownTicks / st.castSpeed);
        this.heroAttack(target, id);
        return true;
      }
      return false;
    };

    if (this.mode === 'auto') {
      const target = this.nearestEnemy();
      if (!target) {
        // floor is clear: walk to the gate
        if (h.x === this.gate.x && h.y === this.gate.y) return;
        if (moveReady) {
          h.moveCd = st.moveEvery;
          const step = this.nextStep(h.x, h.y, this.gate.x, this.gate.y);
          if (step) this.moveHero(step[0], step[1]);
        }
        return;
      }
      // auto heal when low
      if (h.hp < h.maxHp * 0.5) {
        const healId = this.player.loadout.find((id) => SKILLS[id]?.kind === 'heal');
        if (healId && useSkill(healId, target)) return;
      }
      if (weaponReady && this.canHit(h.x, h.y, target.x, target.y, st.weaponRange)) {
        h.attackCd = st.attackEvery;
        this.heroAttack(target);
        return;
      }
      // auto cast a damage skill if in range
      const dmgSkill = this.player.loadout.find((id) => {
        const s = SKILLS[id];
        return s && (s.kind === 'damage' || s.kind === 'field') && this.canHit(h.x, h.y, target.x, target.y, s.range) && (h.cooldowns[id] ?? 0) <= 0 && h.mana >= s.manaCost;
      });
      if (dmgSkill && useSkill(dmgSkill, target)) return;
      if (moveReady) {
        h.moveCd = st.moveEvery;
        const step = this.nextStep(h.x, h.y, target.x, target.y);
        if (step) this.moveHero(step[0], step[1]);
      }
    } else {
      // manual
      if (input.cast != null && input.cast >= 0 && input.cast < this.player.loadout.length) {
        const id = this.player.loadout[input.cast];
        const t = this.nearestEnemy();
        if (t) useSkill(id, t);
      }
      if (input.attack && weaponReady) {
        const t = this.nearestEnemy();
        if (t && this.canHit(h.x, h.y, t.x, t.y, st.weaponRange)) {
          h.attackCd = st.attackEvery;
          this.heroAttack(t);
        }
      }
      if (moveReady) {
        let dx = 0, dy = 0;
        if (input.left) dx = -1; else if (input.right) dx = 1;
        if (input.up) dy = -1; else if (input.down) dy = 1;
        if (dx || dy) {
          h.moveCd = st.moveEvery;
          this.moveHero(dx, dy);
        }
      }
    }
  }

  tickEnemies() {
    for (const e of this.enemies) {
      if (e.hp <= 0) continue;
      if (e.moveCd > 0) e.moveCd -= 1;
      if (e.attackCd > 0) e.attackCd -= 1;
      if (e.tier === 'boss' && e.hp < e.maxHp * 0.5) e.attackDamage = Math.round(e.attackDamage * 1.15);
      const d = dist(e.x, e.y, this.hero.x, this.hero.y);
      const canHit = d <= e.range && (e.range <= 1 || this.lineOfSight(e.x, e.y, this.hero.x, this.hero.y));
      if (canHit) {
        if (e.attackCd <= 0) {
          e.attackCd = e.attackEvery;
          this.enemyAttack(e);
        }
      } else if (e.moveCd <= 0) {
        e.moveCd = e.def?.moveEvery ?? 2;
        this.moveEnemy(e, this.hero.x, this.hero.y);
      }
    }
  }

  tickFields() {
    for (const f of this.fields) {
      f.ticksLeft -= 1;
      if (f.cd > 0) f.cd -= 1;
      if (f.ticksLeft % f.every === 0) {
        for (const e of this.enemies) {
          if (e.hp > 0 && Math.abs(e.x - f.x) + Math.abs(e.y - f.y) <= f.radius) {
            this.hurtEnemy(e, f.dmg);
          }
        }
      }
    }
    this.fields = this.fields.filter((f) => f.ticksLeft > 0);
  }

  step(input: ManualInput): RunResult {
    this.events = [];
    if (this.paused || this.dead) {
      return { snapshot: this.snapshot(), events: this.events };
    }
    this.tick += 1;
    this.tickHero(input);
    if (!this.dead) this.tickEnemies();
    this.tickFields();

    // teleport rune: warp to the safe zone
    if (!this.dead && this.teleport && this.safeZone && this.floorUnlocked()
      && this.hero.x === this.teleport.x && this.hero.y === this.teleport.y) {
      this.hero.x = this.safeZone.x;
      this.hero.y = this.safeZone.y;
      this.addLog('Teleport rune warps the hero to the safe zone.');
    }
    // safe zone: once per floor, freezes the run until closed
    if (!this.dead && this.safeZone && !this.safeZoneTriggered && this.floorUnlocked()
      && this.hero.x === this.safeZone.x && this.hero.y === this.safeZone.y) {
      this.safeZoneTriggered = true;
      this.safeZoneOpen = true;
      this.paused = true;
      this.addLog('Safe zone reached. Rest and trade here.');
    }
    // no enemies left: stepping onto the gate descends automatically (no confirmation needed)
    if (this.floorCleared && !this.dead
      && this.hero.x === this.gate.x && this.hero.y === this.gate.y) {
      this.huntMode = false;
      this.descend();
    }
    return { snapshot: this.snapshot(), events: this.events };
  }

  safeHeal() {
    this.hero.hp = this.hero.maxHp;
    this.hero.mana = this.hero.maxMana;
    this.addLog('Safe zone restores you fully.');
  }

  safeSell(uid: string) {
    const it = this.bag.find((x) => x.uid === uid);
    if (!it) return;
    this.bag = this.bag.filter((x) => x.uid !== uid);
    this.goldFound += sellValue(it);
  }

  closeSafeZone() {
    this.safeZoneOpen = false;
    this.paused = false;
    // leaving the safe zone takes the hero straight to the next floor
    if (this.floorCleared && !this.dead) {
      this.descend();
    }
  }

  snapshot(): RunSnapshot {
    const hero: RunEntityState = {
      id: 'hero', kind: 'hero', name: 'Hero', x: this.hero.x, y: this.hero.y,
      hp: Math.max(0, Math.round(this.hero.hp)), maxHp: this.hero.maxHp,
      mana: Math.round(this.hero.mana), maxMana: this.hero.maxMana,
      color: this.hero.color,
    };
    const enemies: RunEntityState[] = this.enemies.map((e) => ({
      id: e.id, kind: 'enemy', name: e.name, x: e.x, y: e.y,
      hp: Math.max(0, Math.round(e.hp)), maxHp: e.maxHp, tier: e.tier, color: e.color,
    }));
    return {
      active: true, depth: this.depth, floor: this.floor, tick: this.tick,
      cols: this.cols, rows: this.rows, hero, enemies,
      log: [...this.log], bag: [...this.bag], goldFound: this.goldFound,
      mode: this.mode, paused: this.paused,
      floorCleared: this.floorCleared, dead: this.dead,
      portalOpen: this.floorCleared,
      gate: this.floorUnlocked() ? { x: this.gate.x, y: this.gate.y } : null,
      teleport: this.floorUnlocked() && this.teleport ? { ...this.teleport } : null,
      safeZone: this.floorUnlocked() && this.safeZone ? { ...this.safeZone } : null,
      atGate: this.floorUnlocked() && this.hero.x === this.gate.x && this.hero.y === this.gate.y,
      safeZoneOpen: this.safeZoneOpen,
      huntMode: this.huntMode,
      bossFloor: this.isBossFloor(),
      runXp: this.runXp,
      playerLevel: this.player.level,
      playerXp: this.player.xp,
      levelUp: this.pendingLevelUp ? { ...this.pendingLevelUp } : null,
    };
  }
}

// ---------------- Player progression helpers ----------------
export function gainXp(player: PlayerData, amount: number): { levels: number; points: number } {
  player.xp += amount;
  let levels = 0;
  while (player.xp >= xpForLevel(player.level)) {
    player.xp -= xpForLevel(player.level);
    player.level += 1;
    player.attrPoints += 3;
    levels += 1;
  }
  return { levels, points: levels * 3 };
}

export function canUnlockNode(player: PlayerData, id: string): boolean {
  const node = TREE_MAP[id];
  if (!node) return false;
  if (player.treeNodes.includes(id)) return false;
  if (node.requires && !player.treeNodes.includes(node.requires)) return false;
  return player.level - 1 - player.treeNodes.reduce((a, nid) => a + (TREE_MAP[nid]?.cost ?? 0), 0) >= node.cost;
}

export function treePointsAvailable(player: PlayerData): number {
  const spent = player.treeNodes.reduce((a, nid) => a + (TREE_MAP[nid]?.cost ?? 0), 0);
  return Math.max(0, (player.level - 1) - spent);
}

export function equipItem(player: PlayerData, item: Item, stashOut?: Item[]) {
  if (item.kind !== 'gear' || !item.slot) return false;
  const old = player.equipment[item.slot];
  player.equipment[item.slot] = item;
  if (old && stashOut) stashOut.push(old);
  return true;
}

export function newRun(player: PlayerData, depth: number, rng?: RNG): RunEngine {
  return new RunEngine(player, depth, rng);
}

export { MAX_BAG, TICK_MS };
