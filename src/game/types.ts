export type AttrKey = 'vit' | 'str' | 'dex' | 'int';

export type Slot = 'weapon' | 'helmet' | 'armor' | 'boots' | 'offhand' | 'ring' | 'amulet';

export type Rarity = 'common' | 'magic' | 'rare' | 'epic' | 'legendary';

export type BonusKey =
  | 'hp' | 'mana' | 'armor' | 'magicArmor' | 'damage' | 'light'
  | 'crit' | 'critMult' | 'thorns' | 'lifeOnKill' | 'manaRegen' | 'potency' | 'dodge';

export interface ItemBase {
  id: string;
  name: string;
  slot: Slot;
  minDepth: number;
  attr?: AttrKey;
  w?: number;
  h?: number;
  damage?: number;
  armor?: number;
  hp?: number;
  mana?: number;
  magicArmor?: number;
  crit?: number;
  critMult?: number;
  attackEvery?: number;
  dodge?: number;
  magic?: number;
  range?: number;
}

export interface Affix {
  key: string; // attr key or bonus key
  value: number;
}

export interface Item {
  uid: string;
  kind: 'gear' | 'skillbook';
  baseId: string;
  name: string;
  slot?: Slot;
  rarity: Rarity;
  power: number;
  floor: number;
  attrs: Partial<Record<AttrKey, number>>;
  bonuses: Partial<Record<BonusKey, number>>;
  affixes: Affix[];
  skillId?: string; // for skillbooks
  treeNodeId?: string; // for passive-tree skillbooks
  base?: ItemBase;
}

export interface SkillDef {
  id: string;
  name: string;
  attr: AttrKey;
  kind: 'damage' | 'field' | 'buff' | 'heal' | 'blink';
  shape: 'single' | 'adjacent' | 'cone' | 'radius' | 'ground';
  dmgType: string;
  base: number;
  scale: number;
  cooldownTicks: number;
  manaCost: number;
  range: number;
  radius?: number;
  fieldTicks?: number;
  fieldEvery?: number;
  buffTicks?: number;
  desc: string;
}

export interface EnemyDef {
  id: string;
  name: string;
  role: 'combatente' | 'perseguidor' | 'bruto' | 'tanque' | 'atirador';
  tier: 'normal' | 'elite' | 'boss';
  attackMode: 'contact' | 'ranged';
  damageType: 'physical' | 'magic';
  armorClass: 'none' | 'light' | 'medium' | 'heavy';
  moveEvery: number;
  attackEvery: number;
  resist: { physical: number; magic: number };
  color: number;
}

export interface DungeonDef {
  id: string;
  name: string;
  startDepth: number;
  endDepth: number;
  mobs: string[];
  boss: string;
  tint: number;
}

export interface DerivedStats {
  maxHp: number;
  maxMana: number;
  attackDamage: number;
  magicMult: number;
  armor: number;
  magicArmor: number;
  blockChance: number;
  dodge: number;
  critChance: number;
  critMult: number;
  attackEvery: number;
  moveEvery: number;
  castSpeed: number;
  weaponRange: number;
  weaponAttr: AttrKey;
  moveSpeed: number;
}

export interface PlayerData {
  level: number;
  xp: number;
  gold: number;
  potions: number;
  attrPoints: number;
  spent: Record<AttrKey, number>;
  learnedSkills: string[];
  loadout: string[]; // active skill ids (max 4)
  treeNodes: string[]; // unlocked passive node ids
  equipment: Partial<Record<Slot, Item>>;
  stash: Item[];
  bestDepth: number;
  checkpoints: number[]; // unlocked start floors (1 and safe-zone floors 6n+1)
  kills: number;
}

export interface RunEntityState {
  id: string;
  kind: 'hero' | 'enemy';
  name: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  mana?: number;
  maxMana?: number;
  tier?: string;
  color: number;
  attackEvery?: number;
}

export interface RunSnapshot {
  active: boolean;
  depth: number;
  floor: number;
  tick: number;
  cols: number;
  rows: number;
  hero: RunEntityState | null;
  enemies: RunEntityState[];
  log: string[];
  bag: Item[];
  goldFound: number;
  mode: 'auto' | 'manual';
  paused: boolean;
  floorCleared: boolean;
  dead: boolean;
  portalOpen: boolean;
  gate: { x: number; y: number } | null;
  teleport: { x: number; y: number } | null;
  safeZone: { x: number; y: number } | null;
  atGate: boolean;
  safeZoneOpen: boolean;
  huntMode: boolean;
  bossFloor: boolean;
  runXp: number;
  playerLevel: number;
  playerXp: number;
  levelUp: { from: number; to: number } | null;
}

export interface ManualInput {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  attack: boolean;
  cast: number | null; // loadout index
}

export const EMPTY_INPUT: ManualInput = {
  up: false, down: false, left: false, right: false, attack: false, cast: null,
};
