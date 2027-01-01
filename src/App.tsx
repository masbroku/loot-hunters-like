import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PhaserGame } from './game/PhaserGame';
import {
  ATTRS, MAX_BAG, RunEngine, TICK_MS, canUnlockNode, deriveStats, equipItem,
  gainXp, makeDefaultPlayer, newRun, sellValue, treePointsAvailable,
} from './game/sim';
import {
  DUNGEONS, RARITY_COLOR, SKILLS, SKILL_LIST, TREE_MAP, TREE_NODES, dungeonForDepth, xpForLevel,
} from './game/data';
import type { AttrKey, Item, ManualInput, PlayerData, RunSnapshot, Slot } from './game/types';
import { EMPTY_INPUT } from './game/types';

const SAVE_KEY = 'loot-hunters-like-save-v1';
const SLOTS: Slot[] = ['weapon', 'helmet', 'armor', 'boots', 'offhand', 'ring', 'amulet'];
const ATTR_LABEL: Record<AttrKey, string> = { vit: 'VIT', str: 'STR', dex: 'DEX', int: 'INT' };
const ATTR_DESC: Record<AttrKey, string> = {
  vit: 'HP growth + block chance', str: 'Physical damage + some armor',
  dex: 'Move/attack/cast speed + dodge', int: 'Mana, magic damage & healing',
};

function loadPlayer(): PlayerData {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as PlayerData;
      const base = makeDefaultPlayer();
      const equipment = p.equipment && Object.keys(p.equipment).length > 0 ? p.equipment : base.equipment;
      let checkpoints = Array.isArray(p.checkpoints) && p.checkpoints.length ? [...p.checkpoints] : [1];
      // migrate older schemes to the new checkpoint scheme: 6n+1 (7, 13, 19...)
      checkpoints = checkpoints.map((c) => {
        if (c <= 1) return c;
        if (c % 6 === 2) return c - 1; // 6n+2 -> 6n+1
        if (c % 6 === 0) return c + 1; // boss floor -> 6n+1
        return c;
      });
      if (!checkpoints.includes(1)) checkpoints.unshift(1);
      // grant checkpoints already unlocked by the current best depth
      for (let n = 6; n < (p.bestDepth ?? 1); n += 6) {
        if (!checkpoints.includes(n + 1)) checkpoints.push(n + 1);
      }
      checkpoints = Array.from(new Set(checkpoints)).sort((a, b) => a - b);
      return { ...base, ...p, spent: { ...base.spent, ...(p.spent ?? {}) }, equipment, checkpoints, stash: p.stash ?? [] };
    }
  } catch { /* ignore */ }
  return makeDefaultPlayer();
}

function itemSummary(item: Item): string {
  if (item.kind === 'skillbook') {
    if (item.treeNodeId) {
      const n = TREE_MAP[item.treeNodeId];
      return n ? `Passive: ${n.name} — ${n.desc}` : 'Passive skillbook';
    }
    const s = SKILLS[item.skillId ?? ''];
    return s ? `Learn: ${s.name} — ${s.desc}` : 'Skillbook';
  }
  const parts: string[] = [];
  for (const k of ATTRS) if (item.attrs[k]) parts.push(`+${item.attrs[k]} ${ATTR_LABEL[k]}`);
  for (const [k, v] of Object.entries(item.bonuses)) if (v) parts.push(`+${v} ${k}`);
  if (item.base) {
    const b = item.base;
    if (b.damage) parts.push(`${b.damage} dmg`);
    if (b.armor) parts.push(`${b.armor} armor`);
    if (b.hp) parts.push(`+${b.hp} hp`);
    if (b.mana) parts.push(`+${b.mana} mana`);
    if (b.magicArmor) parts.push(`+${b.magicArmor} m.armor`);
  }
  return parts.slice(0, 4).join(' · ') || 'no bonus';
}

function canLearn(item: Item, p: PlayerData): boolean {
  if (item.kind !== 'skillbook') return false;
  if (item.skillId) return !p.learnedSkills.includes(item.skillId);
  if (item.treeNodeId) {
    if (p.treeNodes.includes(item.treeNodeId)) return false;
    const n = TREE_MAP[item.treeNodeId];
    return !!n && (!n.requires || p.treeNodes.includes(n.requires));
  }
  return false;
}

function ItemRow({ item, actions }: { item: Item; actions?: React.ReactNode }) {
  return (
    <div className="item-row">
      <div className="item-main">
        <span className="item-name" style={{ color: RARITY_COLOR[item.rarity] }}>{item.name}</span>
        {item.kind === 'gear' && <span className="item-meta"> {item.slot} · P{item.power}</span>}
        <div className="item-desc">{itemSummary(item)}</div>
      </div>
      {actions && <div className="item-actions">{actions}</div>}
    </div>
  );
}

export default function App() {
  const [player, setPlayer] = useState<PlayerData>(() => loadPlayer());
  const [screen, setScreen] = useState<'town' | 'run'>('town');
  const [tab, setTab] = useState<'hero' | 'bag' | 'tree' | 'dungeon'>('hero');
  const [snapshot, setSnapshot] = useState<RunSnapshot | null>(null);
  const [showBag, setShowBag] = useState(false);
  const [startDepth, setStartDepth] = useState(1);
  const [pending, setPending] = useState<Record<AttrKey, number>>({ vit: 0, str: 0, dex: 0, int: 0 });
  const [equipConfirm, setEquipConfirm] = useState<{ item: Item; old: Item; source: 'stash' | 'run' } | null>(null);
  const [gateDismissed, setGateDismissed] = useState(false);
  const [gatePrompt, setGatePrompt] = useState(false);
  const [levelUp, setLevelUp] = useState<{ from: number; to: number } | null>(null);
  const [skillReplaceFor, setSkillReplaceFor] = useState<string | null>(null);
  const [skillReplaceTarget, setSkillReplaceTarget] = useState<string | null>(null);
  const engineRef = useRef<RunEngine | null>(null);
  const inputRef = useRef<ManualInput>({ ...EMPTY_INPUT });

  useEffect(() => {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(player)); } catch { /* ignore */ }
  }, [player]);

  useEffect(() => {
    const cps = player.checkpoints ?? [1];
    setStartDepth(cps[cps.length - 1] ?? 1);
  }, [player.checkpoints]);
  useEffect(() => { if (snapshot && !snapshot.atGate) setGateDismissed(false); }, [snapshot?.atGate]);
  useEffect(() => {
    if (!snapshot || snapshot.dead || snapshot.safeZoneOpen || showBag) return;
    if (snapshot.atGate && !snapshot.floorCleared && !gateDismissed) {
      const eng = engineRef.current;
      if (eng && !eng.paused) {
        eng.paused = true;
        setSnapshot(eng.snapshot());
      }
      setGatePrompt(true);
    }
  }, [snapshot?.atGate, snapshot?.floorCleared, snapshot?.dead, snapshot?.safeZoneOpen, showBag, gateDismissed]);
  useEffect(() => {
    if (snapshot?.floorCleared && snapshot.bag.length > 0) setShowBag(true);
  }, [snapshot?.floorCleared]);
  useEffect(() => {
    if (snapshot?.levelUp && !levelUp) {
      const eng = engineRef.current;
      if (eng) {
        eng.pendingLevelUp = null;
        eng.paused = true;
        setPlayer({ ...eng.player });
        setPending({ vit: 0, str: 0, dex: 0, int: 0 });
        setLevelUp(snapshot.levelUp);
        setSnapshot(eng.snapshot());
      }
    }
  }, [snapshot?.levelUp]);
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    if (showBag) eng.paused = true;
    else if (!eng.safeZoneOpen) eng.paused = false;
  }, [showBag]);

  // ---------- Town helpers ----------
  const sumPending = pending.vit + pending.str + pending.dex + pending.int;
  const previewSpent = {
    vit: (player.spent.vit ?? 0) + pending.vit,
    str: (player.spent.str ?? 0) + pending.str,
    dex: (player.spent.dex ?? 0) + pending.dex,
    int: (player.spent.int ?? 0) + pending.int,
  };
  const stats = useMemo(
    () => deriveStats({ ...player, spent: previewSpent, attrPoints: player.attrPoints - sumPending }),
    [player, pending],
  );

  const plusAttr = (k: AttrKey) => {
    if (player.attrPoints - sumPending <= 0) return;
    setPending((p) => ({ ...p, [k]: p[k] + 1 }));
  };
  const minusAttr = (k: AttrKey) => {
    if ((player.spent[k] ?? 0) + pending[k] <= 0) return;
    setPending((p) => ({ ...p, [k]: p[k] - 1 }));
  };
  const resetPending = () => setPending({ vit: 0, str: 0, dex: 0, int: 0 });
  const applyAttrs = () => {
    if (sumPending === 0) return;
    setPlayer((p) => {
      const spent = { ...p.spent };
      for (const k of ATTRS) spent[k] = (p.spent[k] ?? 0) + pending[k];
      return { ...p, spent, attrPoints: p.attrPoints - sumPending };
    });
    resetPending();
  };

  const sellStashItem = (uid: string) => {
    setPlayer((p) => {
      const it = p.stash.find((x) => x.uid === uid);
      if (!it) return p;
      return { ...p, stash: p.stash.filter((x) => x.uid !== uid), gold: p.gold + sellValue(it) };
    });
  };

  const learnSkill = (uid: string) => {
    setPlayer((p) => {
      const it = p.stash.find((x) => x.uid === uid);
      if (!it || it.kind !== 'skillbook') return p;
      const stash = p.stash.filter((x) => x.uid !== uid);
      if (it.skillId) {
        if (p.learnedSkills.includes(it.skillId)) return p;
        return { ...p, stash, learnedSkills: [...p.learnedSkills, it.skillId] };
      }
      if (it.treeNodeId) {
        const node = TREE_MAP[it.treeNodeId];
        if (!node || p.treeNodes.includes(it.treeNodeId)) return p;
        if (node.requires && !p.treeNodes.includes(node.requires)) return p;
        return { ...p, stash, treeNodes: [...p.treeNodes, it.treeNodeId] };
      }
      return p;
    });
  };

  const equipFromStash = (uid: string) => {
    setPlayer((p) => {
      const it = p.stash.find((x) => x.uid === uid);
      if (!it || it.kind !== 'gear' || !it.slot) return p;
      const stash = p.stash.filter((x) => x.uid !== uid);
      const old = p.equipment[it.slot];
      if (old) stash.push(old);
      return { ...p, equipment: { ...p.equipment, [it.slot]: it }, stash };
    });
  };

  const unequip = (slot: Slot) => {
    setPlayer((p) => {
      const it = p.equipment[slot];
      if (!it) return p;
      const equipment = { ...p.equipment };
      delete equipment[slot];
      return { ...p, equipment, stash: [...p.stash, it] };
    });
  };

  const toggleLoadout = (id: string) => {
    if (!player.learnedSkills.includes(id)) return;
    if (player.loadout.includes(id)) {
      setPlayer((p) => ({ ...p, loadout: p.loadout.filter((x) => x !== id) }));
      return;
    }
    if (player.loadout.length >= 4) {
      setSkillReplaceFor(id);
      setSkillReplaceTarget(null);
      return;
    }
    setPlayer((p) => ({ ...p, loadout: [...p.loadout, id] }));
  };

  const requestEquipStash = (uid: string) => {
    const it = player.stash.find((x) => x.uid === uid);
    if (!it || it.kind !== 'gear' || !it.slot) return;
    const old = player.equipment[it.slot];
    if (old) setEquipConfirm({ item: it, old, source: 'stash' });
    else equipFromStash(uid);
  };

  const requestEquipRun = (item: Item) => {
    const eng = engineRef.current;
    if (!eng || item.kind !== 'gear' || !item.slot) return;
    const old = eng.player.equipment[item.slot];
    if (old) setEquipConfirm({ item, old, source: 'run' });
    else equipInRun(item);
  };

  const confirmEquip = () => {
    if (!equipConfirm) return;
    if (equipConfirm.source === 'stash') equipFromStash(equipConfirm.item.uid);
    else equipInRun(equipConfirm.item);
    setEquipConfirm(null);
  };

  const confirmSkillReplace = () => {
    if (!skillReplaceFor || !skillReplaceTarget) return;
    setPlayer((p) => {
      if (!p.learnedSkills.includes(skillReplaceFor)) return p;
      const loadout = p.loadout.filter((x) => x !== skillReplaceTarget && x !== skillReplaceFor);
      return { ...p, loadout: [...loadout, skillReplaceFor].slice(0, 4) };
    });
    setSkillReplaceFor(null);
    setSkillReplaceTarget(null);
  };

  const respec = () => {
    setPlayer((p) => {
      const cost = 25 + p.level * 5;
      if (p.gold < cost) return p;
      const points = p.attrPoints + Object.values(p.spent).reduce((a, b) => a + b, 0);
      return { ...p, gold: p.gold - cost, attrPoints: points, spent: { vit: 0, str: 0, dex: 0, int: 0 } };
    });
    resetPending();
  };

  // ---------- Run ----------
  const beginRun = (depth: number) => {
    if (!(player.checkpoints ?? [1]).includes(depth)) depth = 1;
    let p = player;
    if (sumPending !== 0) {
      const spent = { ...player.spent };
      for (const k of ATTRS) spent[k] = (player.spent[k] ?? 0) + pending[k];
      p = { ...player, spent, attrPoints: player.attrPoints - sumPending };
      setPlayer(p);
      resetPending();
    }
    const eng = newRun(p, depth);
    engineRef.current = eng;
    inputRef.current = { ...EMPTY_INPUT };
    setSnapshot(eng.snapshot());
    setShowBag(false);
    setScreen('run');
  };

  const leaveRun = (died: boolean) => {
    const eng = engineRef.current;
    if (eng) {
      const base = eng.player;
      const np: PlayerData = {
        ...base,
        spent: { ...base.spent },
        learnedSkills: [...base.learnedSkills],
        loadout: [...base.loadout],
        treeNodes: [...base.treeNodes],
        equipment: { ...base.equipment },
        stash: [...base.stash, ...eng.bag],
      };
      np.gold = base.gold + Math.max(0, eng.goldFound);
      np.bestDepth = Math.max(base.bestDepth, eng.depth);
      setPlayer(np);
    }
    engineRef.current = null;
    setSnapshot(null);
    setShowBag(false);
    setLevelUp(null);
    setScreen('town');
  };

  const descend = () => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.descend();
    setSnapshot(eng.snapshot());
  };

  const enterGate = () => {
    const eng = engineRef.current;
    if (!eng) return;
    setGateDismissed(true);
    setGatePrompt(false);
    eng.paused = false;
    if (eng.floorCleared) {
      eng.descend();
      setSnapshot(eng.snapshot());
    } else {
      eng.mode = 'auto';
      eng.huntMode = true;
      setSnapshot(eng.snapshot());
    }
  };

  const notYetGate = () => {
    const eng = engineRef.current;
    setGateDismissed(true);
    setGatePrompt(false);
    if (eng) {
      if (!eng.safeZoneOpen) eng.paused = false;
      setSnapshot(eng.snapshot());
    }
  };

  const safeHeal = () => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.safeHeal();
    setSnapshot(eng.snapshot());
  };
  const safeSell = (uid: string) => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.safeSell(uid);
    setPlayer({ ...eng.player });
    setSnapshot(eng.snapshot());
  };
  const closeSafeZone = () => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.closeSafeZone();
    setSnapshot(eng.snapshot());
  };

  const equipInRun = (item: Item) => {
    const eng = engineRef.current;
    if (!eng || item.kind !== 'gear' || !item.slot) return;
    const bag = eng.bag.filter((x) => x.uid !== item.uid);
    const old = eng.player.equipment[item.slot];
    eng.player.equipment[item.slot] = item;
    if (old) bag.push(old);
    eng.bag = bag;
    eng.refreshStats();
    setPlayer({ ...eng.player });
    setSnapshot(eng.snapshot());
  };

  const dismissInRun = (item: Item) => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.bag = eng.bag.filter((x) => x.uid !== item.uid);
    eng.goldFound += Math.round(sellValue(item) * 0.5);
    setSnapshot(eng.snapshot());
  };

  const learnInRun = (item: Item) => {
    const eng = engineRef.current;
    if (!eng || item.kind !== 'skillbook') return;
    const p = eng.player;
    if (item.skillId) {
      if (p.learnedSkills.includes(item.skillId)) return;
      p.learnedSkills = [...p.learnedSkills, item.skillId];
    } else if (item.treeNodeId) {
      const node = TREE_MAP[item.treeNodeId];
      if (!node || p.treeNodes.includes(item.treeNodeId)) return;
      if (node.requires && !p.treeNodes.includes(node.requires)) return;
      p.treeNodes = [...p.treeNodes, item.treeNodeId];
    } else return;
    eng.bag = eng.bag.filter((x) => x.uid !== item.uid);
    setPlayer({ ...p });
    setSnapshot(eng.snapshot());
  };

  // game loop
  useEffect(() => {
    if (screen !== 'run') return;
    const id = window.setInterval(() => {
      const eng = engineRef.current;
      if (!eng) return;
      const res = eng.step(inputRef.current);
      if (inputRef.current.cast !== null) inputRef.current.cast = null;
      setSnapshot(res.snapshot);
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, [screen]);

  // keyboard
  useEffect(() => {
    if (screen !== 'run') return;
    const down = (e: KeyboardEvent) => {
      const inp = inputRef.current;
      if (e.key === 'ArrowUp' || e.key.toLowerCase() === 'w') inp.up = true;
      else if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') inp.down = true;
      else if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') inp.left = true;
      else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') inp.right = true;
      else if (e.key === ' ') { inp.attack = true; e.preventDefault(); }
      else if (['1', '2', '3', '4'].includes(e.key)) inp.cast = Number(e.key) - 1;
      else if (e.key.toLowerCase() === 'e') { inputRef.current = { ...inputRef.current }; setShowBag((s) => !s); }
    };
    const up = (e: KeyboardEvent) => {
      const inp = inputRef.current;
      if (e.key === 'ArrowUp' || e.key.toLowerCase() === 'w') inp.up = false;
      else if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') inp.down = false;
      else if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') inp.left = false;
      else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') inp.right = false;
      else if (e.key === ' ') { inp.attack = false; e.preventDefault(); }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, [screen]);

  const toggleMode = () => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.mode = eng.mode === 'auto' ? 'manual' : 'auto';
    setSnapshot(eng.snapshot());
  };
  const togglePause = () => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.paused = !eng.paused;
    setSnapshot(eng.snapshot());
  };

  const closeLevelUpModal = (apply: boolean) => {
    const eng = engineRef.current;
    if (eng && screen === 'run') {
      if (apply && sumPending !== 0) {
        const p = eng.player;
        const spent = { ...p.spent };
        for (const k of ATTRS) spent[k] = (p.spent[k] ?? 0) + pending[k];
        p.spent = spent;
        p.attrPoints = p.attrPoints - sumPending;
        eng.refreshStats();
        setPlayer({ ...p });
      }
      resetPending();
      if (!eng.safeZoneOpen && !showBag) eng.paused = false;
      setLevelUp(null);
      setSnapshot(eng.snapshot());
    } else {
      if (apply) applyAttrs(); else resetPending();
      setLevelUp(null);
    }
  };

  const renderLevelUpModal = () => {
    if (!levelUp) return null;
    return (
      <div className="modal-backdrop">
        <div className="modal">
          <h3>Level up!</h3>
          <p>Level {levelUp.from} → {levelUp.to}. You have {player.attrPoints - sumPending} attribute point(s) to spend.</p>
          <div className="attr-grid">
            {ATTRS.map((k) => {
              const total = 5 + (player.spent[k] ?? 0) + pending[k];
              return (
                <div key={k} className="attr-card">
                  <div className="attr-head">
                    <strong>{ATTR_LABEL[k]}</strong>
                    <button disabled={(player.spent[k] ?? 0) + pending[k] <= 0} onClick={() => minusAttr(k)}>-</button>
                    <span className="attr-val">{total}</span>
                    <button disabled={player.attrPoints - sumPending <= 0} onClick={() => plusAttr(k)}>+</button>
                  </div>
                  <div className="muted small">{ATTR_DESC[k]}</div>
                </div>
              );
            })}
          </div>
          <div className="derived">
            <span>HP {stats.maxHp}</span>
            <span>MP {stats.maxMana}</span>
            <span>DMG {stats.attackDamage}</span>
            <span>Magic x{stats.magicMult.toFixed(2)}</span>
            <span>Armor {stats.armor}</span>
            <span>M.Armor {stats.magicArmor}</span>
            <span>Block {Math.round(stats.blockChance * 100)}%</span>
            <span>Dodge {Math.round(stats.dodge * 100)}%</span>
            <span>Crit {Math.round(stats.critChance * 100)}% x{stats.critMult.toFixed(2)}</span>
          </div>
          <div className="modal-actions">
            <button className="primary" disabled={sumPending === 0} onClick={() => closeLevelUpModal(true)}>Apply &amp; close</button>
            <button onClick={() => closeLevelUpModal(false)}>Later</button>
          </div>
        </div>
      </div>
    );
  };

  const renderConfirmModals = () => {
    const eqModal = (() => {
      if (!equipConfirm) return null;
      const { item, old, source } = equipConfirm;
      const before = deriveStats(player);
      const slot = item.slot!;
      const after = deriveStats({ ...player, equipment: { ...player.equipment, [slot]: item } });
      const rows: [string, string, string, string][] = [
        ['HP', `${before.maxHp}`, `${after.maxHp}`, `${after.maxHp - before.maxHp >= 0 ? '+' : ''}${after.maxHp - before.maxHp}`],
        ['Mana', `${before.maxMana}`, `${after.maxMana}`, `${after.maxMana - before.maxMana >= 0 ? '+' : ''}${after.maxMana - before.maxMana}`],
        ['Damage', `${before.attackDamage}`, `${after.attackDamage}`, `${after.attackDamage - before.attackDamage >= 0 ? '+' : ''}${after.attackDamage - before.attackDamage}`],
        ['Armor', `${before.armor}`, `${after.armor}`, `${after.armor - before.armor >= 0 ? '+' : ''}${after.armor - before.armor}`],
        ['M.Armor', `${before.magicArmor}`, `${after.magicArmor}`, `${after.magicArmor - before.magicArmor >= 0 ? '+' : ''}${after.magicArmor - before.magicArmor}`],
        ['Block', `${Math.round(before.blockChance * 100)}%`, `${Math.round(after.blockChance * 100)}%`, `${after.blockChance >= before.blockChance ? '+' : ''}${Math.round((after.blockChance - before.blockChance) * 100)}%`],
        ['Dodge', `${Math.round(before.dodge * 100)}%`, `${Math.round(after.dodge * 100)}%`, `${after.dodge >= before.dodge ? '+' : ''}${Math.round((after.dodge - before.dodge) * 100)}%`],
        ['Crit', `${Math.round(before.critChance * 100)}%`, `${Math.round(after.critChance * 100)}%`, `${after.critChance >= before.critChance ? '+' : ''}${Math.round((after.critChance - before.critChance) * 100)}%`],
      ];
      return (
        <div className="modal-backdrop">
          <div className="modal">
            <h3>Replace equipment?</h3>
            <div className="compare-grid">
              <div>
                <div className="muted small">Current</div>
                <ItemRow item={old} />
              </div>
              <div>
                <div className="muted small">New</div>
                <ItemRow item={item} />
              </div>
            </div>
            <table className="diff-table">
              <thead><tr><th>Stat</th><th>Now</th><th>After</th><th>Δ</th></tr></thead>
              <tbody>
                {rows.filter(([, a, b, d]) => a !== b).map(([label, a, b, d]) => (
                  <tr key={label}>
                    <td>{label}</td><td>{a}</td><td>{b}</td>
                    <td className={d.startsWith('-') ? 'neg' : 'pos'}>{d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="modal-actions">
              <button className="primary" onClick={confirmEquip}>Confirm replace</button>
              <button onClick={() => setEquipConfirm(null)}>Cancel</button>
            </div>
          </div>
        </div>
      );
    })();

    const skillModal = (() => {
      if (!skillReplaceFor) return null;
      const newSkill = SKILLS[skillReplaceFor];
      const current = skillReplaceTarget ? SKILLS[skillReplaceTarget] : null;
      return (
        <div className="modal-backdrop">
          <div className="modal">
            <h3>Loadout full — replace a skill?</h3>
            <p>Choose which current skill to replace with <strong>{newSkill?.name}</strong>:</p>
            <div className="skill-list">
              {player.loadout.map((id) => (
                <button key={id} className={skillReplaceTarget === id ? 'active' : ''} onClick={() => setSkillReplaceTarget(id)}>
                  <strong>{SKILLS[id]?.name ?? id}</strong>
                  <span className="muted small"> {SKILLS[id]?.manaCost}mp · {SKILLS[id]?.cooldownTicks}t</span>
                  <div className="muted small">{SKILLS[id]?.desc}</div>
                </button>
              ))}
            </div>
            {current && (
              <div className="compare-grid" style={{ marginTop: 10 }}>
                <div>
                  <div className="muted small">Replacing</div>
                  <div className="skill-preview">
                    <strong>{current.name}</strong>
                    <div className="muted small">{current.attr.toUpperCase()} · {current.manaCost} mp · {current.cooldownTicks}t</div>
                    <div className="muted small">{current.desc}</div>
                  </div>
                </div>
                <div>
                  <div className="muted small">New</div>
                  <div className="skill-preview">
                    <strong>{newSkill?.name}</strong>
                    <div className="muted small">{newSkill?.attr.toUpperCase()} · {newSkill?.manaCost} mp · {newSkill?.cooldownTicks}t</div>
                    <div className="muted small">{newSkill?.desc}</div>
                  </div>
                </div>
              </div>
            )}
            <div className="modal-actions">
              <button className="primary" disabled={!skillReplaceTarget} onClick={confirmSkillReplace}>Confirm replace</button>
              <button onClick={() => { setSkillReplaceFor(null); setSkillReplaceTarget(null); }}>Cancel</button>
            </div>
          </div>
        </div>
      );
    })();

    return <>{eqModal}{skillModal}</>;
  };

  // ---------- Render: run ----------
  if (screen === 'run' && snapshot) {
    const eng = engineRef.current!;
    const hpPct = snapshot.hero ? (snapshot.hero.hp / snapshot.hero.maxHp) * 100 : 0;
    const mpPct = snapshot.hero && snapshot.hero.maxMana ? ((snapshot.hero.mana ?? 0) / snapshot.hero.maxMana) * 100 : 0;
    return (
      <div className="app run-screen">
        <div className="topbar">
          <div><strong>Depth {snapshot.depth}</strong> · Floor {snapshot.floor}{snapshot.bossFloor ? ' · BOSS FLOOR' : ''}</div>
          <div className="topbar-right">
            <span className="gold">+{snapshot.goldFound}g</span>
            <span className="bag-count">Bag {snapshot.bag.length}/{MAX_BAG}</span>
          </div>
        </div>
        <div className="hud">
          <div className="bar-row">
            <span className="hud-label">HP</span>
            <div className="bar"><div className="bar-fill hp" style={{ width: `${hpPct}%` }} /></div>
            <span className="hud-val">{snapshot.hero?.hp}/{snapshot.hero?.maxHp}</span>
          </div>
          <div className="bar-row">
            <span className="hud-label">MP</span>
            <div className="bar"><div className="bar-fill mp" style={{ width: `${mpPct}%` }} /></div>
            <span className="hud-val">{snapshot.hero?.mana}/{snapshot.hero?.maxMana}</span>
          </div>
          {(() => {
            const lv = snapshot.playerLevel;
            const xp = snapshot.playerXp;
            const next = xpForLevel(lv);
            const pct = Math.min(100, (xp / next) * 100);
            return (
              <div className="bar-row">
                <span className="hud-label">XP</span>
                <div className="bar"><div className="bar-fill xp" style={{ width: `${pct}%` }} /></div>
                <span className="hud-val">Lv {lv} · {xp}/{next}</span>
              </div>
            );
          })()}
          <div className="controls-row">
            <button onClick={toggleMode} className={snapshot.mode === 'manual' ? 'active' : ''}>
              {snapshot.mode === 'manual' ? 'Manual' : 'Auto'}
            </button>
            <button onClick={togglePause}>{snapshot.paused ? 'Resume' : 'Pause'}</button>
            <button onClick={() => setShowBag((s) => !s)}>Bag [E]</button>
          </div>
          {snapshot.floorCleared && !snapshot.dead && (
            <div className="notice">Floor cleared — reach the gate to descend{snapshot.mode === 'auto' ? ' (auto-walking)' : ''}.</div>
          )}
          {snapshot.huntMode && !snapshot.floorCleared && (
            <div className="notice">Hunting remaining monsters, then returning to the gate…</div>
          )}
        </div>

        <div className="canvas-wrap">
          <PhaserGame getEngine={() => engineRef.current} />
        </div>

        <div className="run-log">
          {snapshot.log.slice(-3).map((l, i) => <div key={i}>{l}</div>)}
        </div>

        {snapshot.mode === 'manual' && (
          <div className="manual-hint">
            WASD/Arrows move · Space attack · 1–4 cast
            {player.loadout.map((id, i) => (
              <span key={id} className="skill-key">[{i + 1}] {SKILLS[id]?.name ?? id}</span>
            ))}
          </div>
        )}

        {gatePrompt && !snapshot.dead && !snapshot.safeZoneOpen && !showBag && (
          <div className="modal-backdrop">
            <div className="modal">
              <h3>The gate is guarded</h3>
              <p>Enemies still remain on this floor. The hero will hunt them, defeat the floor boss, then return to the gate and descend.</p>
              <div className="modal-actions">
                <button className="primary" onClick={enterGate}>Hunt monsters & return</button>
                <button onClick={notYetGate}>Not yet</button>
              </div>
            </div>
          </div>
        )}

        {snapshot.safeZoneOpen && (
          <div className="modal-backdrop">
            <div className="modal">
              <h3>Safe Zone</h3>
              <p>No enemies can reach you here. Rest and sell what you carry.</p>
              <div className="modal-actions">
                <button className="primary" onClick={safeHeal}>Rest — full HP &amp; MP</button>
                <button onClick={closeSafeZone}>Continue run</button>
                <button onClick={() => leaveRun(false)}>Return to town</button>
              </div>
              <h3 style={{ marginTop: 14 }}>Sell from bag {snapshot.bag.length}/{MAX_BAG}</h3>
              <div className="loot-list">
                {snapshot.bag.length === 0 && <div className="muted">Bag is empty.</div>}
                {snapshot.bag.map((it) => (
                  <ItemRow key={it.uid} item={it} actions={
                    <button onClick={() => safeSell(it.uid)}>Sell {sellValue(it)}g</button>
                  } />
                ))}
              </div>
            </div>
          </div>
        )}

        {snapshot.dead && (
          <div className="modal-backdrop">
            <div className="modal">
              <h3>You fell</h3>
              <p>Your bag was lost and part of your gold haul was cut. You still keep progression XP and your equipped gear.</p>
              <div className="modal-actions">
                <button className="primary" onClick={() => leaveRun(true)}>Return to town</button>
              </div>
            </div>
          </div>
        )}

        {showBag && !snapshot.dead && !snapshot.safeZoneOpen && (
          <div className="modal-backdrop">
            <div className="modal">
              <h3>Run Bag {snapshot.bag.length}/{MAX_BAG}</h3>
              <div className="loot-list">
                {snapshot.bag.length === 0 && <div className="muted">Bag is empty.</div>}
                {snapshot.bag.map((it) => (
                  <ItemRow key={it.uid} item={it} actions={
                    <>
                      {it.kind === 'gear' && <button onClick={() => requestEquipRun(it)}>Equip</button>}
                      {canLearn(it, player) && (
                        <button onClick={() => learnInRun(it)}>Learn</button>
                      )}
                      <button onClick={() => dismissInRun(it)}>Dismiss</button>
                    </>
                  } />
                ))}
              </div>
              <div className="modal-actions">
                <button className="primary" onClick={() => setShowBag(false)}>Close</button>
              </div>
            </div>
          </div>
        )}
        {renderConfirmModals()}
        {renderLevelUpModal()}
      </div>
    );
  }

  // ---------- Render: town ----------
  const nextXp = xpForLevel(player.level);
  const treePts = treePointsAvailable(player);

  return (
    <div className="app town-screen">
      <div className="topbar">
        <div className="brand">Loot Hunters-like</div>
        <div className="topbar-right">
          <span>Lv {player.level}</span>
          <span className="gold">{player.gold}g</span>
          <span>Depth {player.bestDepth}</span>
        </div>
      </div>
      <div className="xpbar"><div className="bar-fill xp" style={{ width: `${(player.xp / nextXp) * 100}%` }} /></div>

      <div className="tabs">
        {(['hero', 'bag', 'tree', 'dungeon'] as const).map((t) => (
          <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
            {t === 'hero' ? 'Hero' : t === 'bag' ? `Bag (${player.stash.length})` : t === 'tree' ? 'Skill Tree' : 'Dungeon'}
          </button>
        ))}
      </div>

      {tab === 'hero' && (
        <div className="panel">
          <section>
            <h3>Attributes <span className="muted">({player.attrPoints - sumPending} points free)</span></h3>
            <div className="attr-grid">
              {ATTRS.map((k) => {
                const total = 5 + (player.spent[k] ?? 0) + pending[k];
                return (
                  <div key={k} className="attr-card">
                    <div className="attr-head">
                      <strong>{ATTR_LABEL[k]}</strong>
                      <button disabled={(player.spent[k] ?? 0) + pending[k] <= 0} onClick={() => minusAttr(k)}>-</button>
                      <span className="attr-val">{total}</span>
                      <button disabled={player.attrPoints - sumPending <= 0} onClick={() => plusAttr(k)}>+</button>
                    </div>
                    <div className="muted small">{ATTR_DESC[k]}</div>
                  </div>
                );
              })}
            </div>
            <div className="attr-actions">
              <button className="primary" disabled={sumPending === 0} onClick={applyAttrs}>Apply changes</button>
              <button disabled={sumPending === 0} onClick={resetPending}>Reset</button>
              <span className="muted small">{sumPending >= 0 ? `${sumPending} pending` : `${-sumPending} refunded`}</span>
            </div>
            <div className="derived">
              <span>HP {stats.maxHp}</span>
              <span>MP {stats.maxMana}</span>
              <span>DMG {stats.attackDamage}</span>
              <span>Magic x{stats.magicMult.toFixed(2)}</span>
              <span>Armor {stats.armor}</span>
              <span>M.Armor {stats.magicArmor}</span>
              <span>Block {Math.round(stats.blockChance * 100)}%</span>
              <span>Dodge {Math.round(stats.dodge * 100)}%</span>
              <span>Crit {Math.round(stats.critChance * 100)}% x{stats.critMult.toFixed(2)}</span>
            </div>
            <button onClick={respec}>Respec ({25 + player.level * 5}g)</button>
          </section>

          <section>
            <h3>Equipment</h3>
            <div className="slot-list">
              {SLOTS.map((slot) => {
                const it = player.equipment[slot];
                return (
                  <div key={slot} className="slot-row">
                    <span className="slot-label">{slot}</span>
                    {it ? (
                      <ItemRow item={it} actions={<button onClick={() => unequip(slot)}>Unequip</button>} />
                    ) : <span className="muted">— empty —</span>}
                  </div>
                );
              })}
            </div>
          </section>

          <section>
            <h3>Skill Loadout <span className="muted">({player.loadout.length}/4 active)</span></h3>
            {player.learnedSkills.length === 0 && <div className="muted">No skills yet. Find skillbooks in dungeons.</div>}
            <div className="skill-list">
              {player.learnedSkills.map((id) => {
                const s = SKILLS[id];
                const on = player.loadout.includes(id);
                return (
                  <button key={id} className={`skill-chip ${on ? 'active' : ''}`} onClick={() => toggleLoadout(id)}>
                    <strong>{s?.name ?? id}</strong>
                    <span className="muted small"> {s?.attr?.toUpperCase()} · {s?.manaCost}mp · {s?.cooldownTicks}t</span>
                    <div className="muted small">{s?.desc}</div>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {tab === 'bag' && (
        <div className="panel">
          <h3>Stash ({player.stash.length})</h3>
          {player.stash.length === 0 && <div className="muted">Empty. Go loot a dungeon.</div>}
          <div className="loot-list">
            {player.stash.map((it) => (
              <ItemRow key={it.uid} item={it} actions={
                <>
                  {it.kind === 'gear' && <button onClick={() => requestEquipStash(it.uid)}>Equip</button>}
                  {canLearn(it, player) && (
                    <button onClick={() => learnSkill(it.uid)}>Learn</button>
                  )}
                  <button onClick={() => sellStashItem(it.uid)}>Sell {sellValue(it)}g</button>
                </>
              } />
            ))}
          </div>
        </div>
      )}

      {tab === 'tree' && (
        <div className="panel">
          <h3>Skill Tree <span className="muted">({player.treeNodes.length}/{TREE_NODES.length} unlocked)</span></h3>
          <p className="muted small">Passives are learned only from Tomes found in dungeons. Find the matching book, then consume it in your Bag.</p>
          <div className="tree-list">
            {TREE_NODES.map((n) => {
              const owned = player.treeNodes.includes(n.id);
              const locked = !!n.requires && !player.treeNodes.includes(n.requires);
              const book = player.stash.find((it) => it.kind === 'skillbook' && it.treeNodeId === n.id);
              return (
                <div key={n.id} className={`tree-node ${owned ? 'owned' : ''} ${locked ? 'locked' : ''}`}>
                  <div>
                    <strong>{n.name}</strong> <span className="muted small">{n.requires ? `needs ${n.requires}` : ''}</span>
                    <div className="muted small">{n.desc}</div>
                  </div>
                  {owned ? (
                    <span className="muted small">Owned</span>
                  ) : locked ? (
                    <span className="muted small">Locked</span>
                  ) : book ? (
                    <button onClick={() => learnSkill(book.uid)}>Use skillbook</button>
                  ) : (
                    <span className="muted small">needs skillbook</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'dungeon' && (
        <div className="panel">
          <h3>Enter a dungeon</h3>
          <p className="muted small">Boss room on every 6th floor (6, 12, 18…). Defeating it leads to a safe zone, then to floor 7, 13, 19… — entering the safe zone unlocks teleport to that next floor.</p>
          <div className="depth-picker">
            {(player.checkpoints ?? [1]).map((d) => (
              <button key={d} className={startDepth === d ? 'active' : ''} onClick={() => setStartDepth(d)}>
                Depth {d}
              </button>
            ))}
          </div>
          <p className="muted">Starting at {dungeonForDepth(startDepth).name} — {dungeonForDepth(startDepth).mobs.join(', ')}</p>
          <button className="primary big" onClick={() => beginRun(startDepth)}>Enter the dungeon</button>
          <p className="muted small">Up to 4 skills can be cast (keys 1–4) in manual mode. Skills come from skillbooks.</p>
        </div>
      )}
      {renderLevelUpModal()}
      {renderConfirmModals()}
    </div>
  );
}
