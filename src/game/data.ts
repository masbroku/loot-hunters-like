import type { DungeonDef, EnemyDef, ItemBase, SkillDef } from './types';

// ---------- Item bases (original, in-house names) ----------
export const ITEM_BASES: ItemBase[] = [
  // weapons
  { id: 'rusty_blade', name: 'Rusty Blade', slot: 'weapon', minDepth: 1, attr: 'str', damage: 6, w: 1, h: 2 },
  { id: 'short_sword', name: 'Short Sword', slot: 'weapon', minDepth: 2, attr: 'str', damage: 9, crit: 0.05, critMult: 1.7 },
  { id: 'hand_axe', name: 'Hand Axe', slot: 'weapon', minDepth: 4, attr: 'str', damage: 14, attackEvery: 3 },
  { id: 'great_sword', name: 'Great Sword', slot: 'weapon', minDepth: 8, attr: 'str', damage: 24, crit: 0.08, critMult: 2.1, attackEvery: 3 },
  { id: 'hunting_bow', name: 'Hunting Bow', slot: 'weapon', minDepth: 3, attr: 'dex', damage: 10, crit: 0.12, critMult: 1.8, range: 5 },
  { id: 'quick_dagger', name: 'Quick Dagger', slot: 'weapon', minDepth: 1, attr: 'dex', damage: 5, crit: 0.15, critMult: 1.6 },
  { id: 'oak_staff', name: 'Oak Staff', slot: 'weapon', minDepth: 2, attr: 'int', damage: 7, crit: 0.04, critMult: 1.5, range: 4 },
  { id: 'runed_staff', name: 'Runed Staff', slot: 'weapon', minDepth: 6, attr: 'int', damage: 15, crit: 0.06, critMult: 1.6, range: 4 },
  { id: 'bone_wand', name: 'Bone Wand', slot: 'weapon', minDepth: 10, attr: 'int', damage: 24, crit: 0.07, critMult: 1.7, range: 5 },
  // helmets
  { id: 'cloth_hood', name: 'Cloth Hood', slot: 'helmet', minDepth: 1, armor: 1, hp: 6, mana: 6 },
  { id: 'iron_helm', name: 'Iron Helm', slot: 'helmet', minDepth: 3, armor: 4, hp: 12 },
  { id: 'sentinel_helm', name: 'Sentinel Helm', slot: 'helmet', minDepth: 7, armor: 8, hp: 24, magicArmor: 2 },
  // armor
  { id: 'leather_tunic', name: 'Leather Tunic', slot: 'armor', minDepth: 1, armor: 2, hp: 8, dodge: 0.02 },
  { id: 'chain_mail', name: 'Chain Mail', slot: 'armor', minDepth: 4, armor: 6, hp: 18 },
  { id: 'wizard_robe', name: 'Wizard Robe', slot: 'armor', minDepth: 5, armor: 3, hp: 12, mana: 24, magicArmor: 4 },
  { id: 'dread_plate', name: 'Dread Plate', slot: 'armor', minDepth: 10, armor: 13, hp: 42, magicArmor: 3 },
  // boots
  { id: 'leather_boots', name: 'Leather Boots', slot: 'boots', minDepth: 1, armor: 1, dodge: 0.02 },
  { id: 'traveler_boots', name: 'Traveler Boots', slot: 'boots', minDepth: 4, armor: 2, dodge: 0.04, hp: 8 },
  { id: 'frost_boots', name: 'Frost Boots', slot: 'boots', minDepth: 8, armor: 4, magicArmor: 4, hp: 14, dodge: 0.03 },
  // offhand
  { id: 'wooden_shield', name: 'Wooden Shield', slot: 'offhand', minDepth: 1, armor: 3, hp: 8 },
  { id: 'iron_shield', name: 'Iron Shield', slot: 'offhand', minDepth: 5, armor: 7, hp: 18 },
  { id: 'spell_focus', name: 'Spell Focus', slot: 'offhand', minDepth: 3, mana: 20, magicArmor: 3, dodge: 0.01 },
  // rings
  { id: 'copper_ring', name: 'Copper Ring', slot: 'ring', minDepth: 1, crit: 0.03, hp: 5 },
  { id: 'blood_ring', name: 'Blood Ring', slot: 'ring', minDepth: 6, damage: 3, crit: 0.04, hp: 10 },
  { id: 'sapphire_ring', name: 'Sapphire Ring', slot: 'ring', minDepth: 9, mana: 30, magicArmor: 4, magic: 4 },
  // amulets
  { id: 'bone_charm', name: 'Bone Charm', slot: 'amulet', minDepth: 2, hp: 10, magicArmor: 1 },
  { id: 'amber_pendant', name: 'Amber Pendant', slot: 'amulet', minDepth: 6, mana: 18, critMult: 0.15 },
  { id: 'warden_totem', name: 'Warden Totem', slot: 'amulet', minDepth: 10, armor: 4, magicArmor: 5, hp: 22 },
];

// ---------- Enemies ----------
export const ENEMIES: Record<string, EnemyDef> = {
  rat: { id: 'rat', name: 'Dungeon Rat', role: 'combatente', tier: 'normal', attackMode: 'contact', damageType: 'physical', armorClass: 'none', moveEvery: 2, attackEvery: 3, resist: { physical: 0, magic: 0 }, color: 0x8a6f5a },
  bat: { id: 'bat', name: 'Cave Bat', role: 'perseguidor', tier: 'normal', attackMode: 'contact', damageType: 'physical', armorClass: 'light', moveEvery: 1, attackEvery: 3, resist: { physical: 0, magic: 10 }, color: 0x6b5b8a },
  slime: { id: 'slime', name: 'Acid Slime', role: 'combatente', tier: 'normal', attackMode: 'contact', damageType: 'magic', armorClass: 'none', moveEvery: 2, attackEvery: 3, resist: { physical: 10, magic: 20 }, color: 0x5a9a4a },
  skeleton: { id: 'skeleton', name: 'Bone Sentinel', role: 'combatente', tier: 'normal', attackMode: 'contact', damageType: 'physical', armorClass: 'light', moveEvery: 2, attackEvery: 3, resist: { physical: 10, magic: 0 }, color: 0xcfcfcf },
  imp: { id: 'imp', name: 'Cinder Imp', role: 'atirador', tier: 'normal', attackMode: 'ranged', damageType: 'magic', armorClass: 'light', moveEvery: 2, attackEvery: 3, resist: { physical: 0, magic: 25 }, color: 0xd06a3a },
  orc: { id: 'orc', name: 'Orc Bruiser', role: 'bruto', tier: 'normal', attackMode: 'contact', damageType: 'physical', armorClass: 'medium', moveEvery: 3, attackEvery: 4, resist: { physical: 15, magic: 0 }, color: 0x4a7a4a },
  golem: { id: 'golem', name: 'Stone Golem', role: 'tanque', tier: 'normal', attackMode: 'contact', damageType: 'physical', armorClass: 'heavy', moveEvery: 4, attackEvery: 3, resist: { physical: 25, magic: 0 }, color: 0x7a7a7a },
  spectre: { id: 'spectre', name: 'Gloom Spectre', role: 'perseguidor', tier: 'elite', attackMode: 'contact', damageType: 'magic', armorClass: 'none', moveEvery: 1, attackEvery: 3, resist: { physical: 0, magic: 40 }, color: 0x4a5a8a },
  ogre_boss: { id: 'ogre_boss', name: 'Ogre Overseer', role: 'bruto', tier: 'boss', attackMode: 'contact', damageType: 'physical', armorClass: 'heavy', moveEvery: 3, attackEvery: 4, resist: { physical: 20, magic: 10 }, color: 0xb85a3a },
  lich_boss: { id: 'lich_boss', name: 'Lich of the Deep', role: 'atirador', tier: 'boss', attackMode: 'ranged', damageType: 'magic', armorClass: 'light', moveEvery: 2, attackEvery: 3, resist: { physical: 10, magic: 35 }, color: 0x9a5ad0 },
};

export const DUNGEONS: DungeonDef[] = [
  { id: 'cellar', name: 'The Cellar', startDepth: 1, endDepth: 3, mobs: ['rat', 'bat', 'slime'], boss: 'ogre_boss', tint: 0x3a332c },
  { id: 'crypt', name: 'Bone Crypt', startDepth: 4, endDepth: 7, mobs: ['skeleton', 'bat', 'orc', 'slime'], boss: 'ogre_boss', tint: 0x2f3a44 },
  { id: 'depths', name: 'Ember Depths', startDepth: 8, endDepth: 12, mobs: ['imp', 'orc', 'golem', 'spectre'], boss: 'lich_boss', tint: 0x3a2626 },
  { id: 'abyss', name: 'The Deep Abyss', startDepth: 13, endDepth: 20, mobs: ['spectre', 'golem', 'imp', 'orc'], boss: 'lich_boss', tint: 0x241f30 },
];

// ---------- Skills (learned from skillbooks) ----------
export const SKILLS: Record<string, SkillDef> = {
  firebolt: { id: 'firebolt', name: 'Firebolt', attr: 'int', kind: 'damage', shape: 'single', dmgType: 'magic', base: 12, scale: 2.2, cooldownTicks: 8, manaCost: 5, range: 5, desc: 'Hurl a bolt of flame at one enemy.' },
  cleave: { id: 'cleave', name: 'Cleave', attr: 'str', kind: 'damage', shape: 'adjacent', dmgType: 'physical', base: 10, scale: 1.6, cooldownTicks: 8, manaCost: 3, range: 1, desc: 'Strike every adjacent enemy.' },
  powershot: { id: 'powershot', name: 'Power Shot', attr: 'dex', kind: 'damage', shape: 'single', dmgType: 'physical', base: 14, scale: 2.0, cooldownTicks: 9, manaCost: 4, range: 6, desc: 'A careful shot at a distant enemy.' },
  frostnova: { id: 'frostnova', name: 'Frost Nova', attr: 'int', kind: 'damage', shape: 'radius', dmgType: 'magic', base: 9, scale: 1.4, cooldownTicks: 14, manaCost: 10, range: 0, radius: 2, desc: 'Freezing burst around you.' },
  whirl: { id: 'whirl', name: 'Whirlwind', attr: 'dex', kind: 'damage', shape: 'adjacent', dmgType: 'physical', base: 12, scale: 1.8, cooldownTicks: 10, manaCost: 4, range: 1, desc: 'Spin, hitting all adjacent foes.' },
  poisoncloud: { id: 'poisoncloud', name: 'Poison Cloud', attr: 'int', kind: 'field', shape: 'ground', dmgType: 'magic', base: 6, scale: 0.9, cooldownTicks: 14, manaCost: 9, range: 4, radius: 1, fieldTicks: 20, fieldEvery: 4, desc: 'A lingering cloud at a target tile.' },
  heal: { id: 'heal', name: 'Mend Wounds', attr: 'int', kind: 'heal', shape: 'single', dmgType: 'holy', base: 28, scale: 2.4, cooldownTicks: 16, manaCost: 10, range: 0, desc: 'Restore health. Scales with INT.' },
  shield: { id: 'shield', name: 'Aegis', attr: 'int', kind: 'buff', shape: 'single', dmgType: 'holy', base: 0, scale: 0, cooldownTicks: 22, manaCost: 8, range: 0, buffTicks: 16, desc: 'Temporarily raise your armor and magic armor.' },
  blink: { id: 'blink', name: 'Blink', attr: 'dex', kind: 'blink', shape: 'single', dmgType: 'physical', base: 0, scale: 0, cooldownTicks: 18, manaCost: 6, range: 4, desc: 'Leap away from nearby enemies.' },
  drain: { id: 'drain', name: 'Life Siphon', attr: 'int', kind: 'damage', shape: 'single', dmgType: 'magic', base: 9, scale: 1.2, cooldownTicks: 12, manaCost: 8, range: 4, desc: 'Deal damage and heal for a portion of it.' },
  ground_slam: { id: 'ground_slam', name: 'Ground Slam', attr: 'str', kind: 'damage', shape: 'radius', dmgType: 'physical', base: 13, scale: 1.7, cooldownTicks: 12, manaCost: 4, range: 0, radius: 1, desc: 'Shockwave around you.' },
  arc_burst: { id: 'arc_burst', name: 'Arcane Burst', attr: 'int', kind: 'damage', shape: 'single', dmgType: 'magic', base: 18, scale: 2.8, cooldownTicks: 16, manaCost: 12, range: 5, desc: 'A heavy arcane strike.' },
};

export const SKILL_LIST = Object.values(SKILLS);

// ---------- Rarity tables ----------
export const RARITIES = ['common', 'magic', 'rare', 'epic', 'legendary'] as const;

export const RARITY_AFFIX_COUNT: Record<string, number> = { common: 0, magic: 1, rare: 2, epic: 3, legendary: 4 };
export const RARITY_MULT: Record<string, number> = { common: 1, magic: 1.15, rare: 1.35, epic: 1.6, legendary: 2 };
export const RARITY_VALUE: Record<string, number> = { common: 1, magic: 2.5, rare: 5, epic: 10, legendary: 22 };
export const RARITY_COLOR: Record<string, string> = {
  common: '#c9c4b8', magic: '#6fa8ff', rare: '#f2d24b', epic: '#c06bff', legendary: '#ff9a3c',
};

// ---------- Passive skill tree (classless) ----------
export interface TreeNode { id: string; name: string; desc: string; cost: number; requires?: string; effect: Record<string, number>; }

export const TREE_NODES: TreeNode[] = [
  { id: 'toughness', name: 'Toughness', desc: '+10% max HP', cost: 1, effect: { hpPct: 0.1 } },
  { id: 'bulwark', name: 'Bulwark', desc: '+3% block chance', cost: 1, requires: 'toughness', effect: { block: 0.03 } },
  { id: 'brutality', name: 'Brutality', desc: '+10% physical damage', cost: 1, effect: { physPct: 0.1 } },
  { id: 'precision', name: 'Precision', desc: '+5% crit chance', cost: 1, effect: { crit: 0.05 } },
  { id: 'evasion', name: 'Evasion', desc: '+4% dodge', cost: 1, effect: { dodge: 0.04 } },
  { id: 'deep_manapool', name: 'Deep Mana Pool', desc: '+25% max mana', cost: 1, effect: { manaPct: 0.25 } },
  { id: 'spell_power', name: 'Spell Power', desc: '+12% magic damage', cost: 1, requires: 'deep_manapool', effect: { magicPct: 0.12 } },
  { id: 'quick_hands', name: 'Quick Hands', desc: '+8% attack & cast speed', cost: 1, effect: { haste: 0.08 } },
  { id: 'lifesteal', name: 'Blood Pact', desc: '+2 life on kill', cost: 1, effect: { lifeOnKill: 2 } },
  { id: 'iron_skin', name: 'Iron Skin', desc: '+5 armor and magic armor', cost: 1, effect: { armor: 5 } },
];

export const TREE_MAP: Record<string, TreeNode> = Object.fromEntries(TREE_NODES.map((n) => [n.id, n]));

export function xpForLevel(level: number): number {
  // gentle curve for prototype
  return Math.floor(60 * Math.pow(level, 1.55));
}

export function dungeonForDepth(depth: number): DungeonDef {
  return DUNGEONS.find((d) => depth >= d.startDepth && depth <= d.endDepth) || DUNGEONS[DUNGEONS.length - 1];
}
