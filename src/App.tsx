import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PhaserGame } from './game/PhaserGame';
import {
  ATTRS, MAX_BAG, RunEngine, TICK_MS, canUnlockNode, deriveStats, equipItem,
  gainXp, makeDefaultPlayer, newRun, sellValue, treePointsAvailable,
} from './game/sim';
import {
  DUNGEONS, RARITY_COLOR, SKILLS, SKILL_LIST, TREE_NODES, dungeonForDepth, xpForLevel,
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
      return { ...base, ...p, spent: { ...base.spent, ...(p.spent ?? {}) }, equipment: p.equipment ?? {}, stash: p.stash ?? [] };
    }
  } catch { /* ignore */ }
  return makeDefaultPlayer();
}

function itemSummary(item: Item): string {
  if (item.kind === 'skillbook') {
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
  const engineRef = useRef<RunEngine | null>(null);
  const inputRef = useRef<ManualInput>({ ...EMPTY_INPUT });

  useEffect(() => {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(player)); } catch { /* ignore */ }
  }, [player]);

  useEffect(() => { setStartDepth(Math.max(1, player.bestDepth)); }, [player.bestDepth]);

  // ---------- Town helpers ----------
  const stats = useMemo(() => deriveStats(player), [player]);

  const allocate = (k: AttrKey) => {
    setPlayer((p) => p.attrPoints <= 0 ? p : {
      ...p, attrPoints: p.attrPoints - 1, spent: { ...p.spent, [k]: (p.spent[k] ?? 0) + 1 },
    });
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
      if (!it || it.kind !== 'skillbook' || !it.skillId) return p;
      if (p.learnedSkills.includes(it.skillId)) return p;
      return {
        ...p, stash: p.stash.filter((x) => x.uid !== uid),
        learnedSkills: [...p.learnedSkills, it.skillId],
      };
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
    setPlayer((p) => {
      if (!p.learnedSkills.includes(id)) return p;
      if (p.loadout.includes(id)) return { ...p, loadout: p.loadout.filter((x) => x !== id) };
      if (p.loadout.length >= 4) return p;
      return { ...p, loadout: [...p.loadout, id] };
    });
  };

  const unlockNode = (id: string) => {
    setPlayer((p) => canUnlockNode(p, id) ? { ...p, treeNodes: [...p.treeNodes, id] } : p);
  };

  const respec = () => {
    setPlayer((p) => {
      const cost = 25 + p.level * 5;
      if (p.gold < cost) return p;
      const points = p.attrPoints + Object.values(p.spent).reduce((a, b) => a + b, 0);
      return { ...p, gold: p.gold - cost, attrPoints: points, spent: { vit: 0, str: 0, dex: 0, int: 0 } };
    });
  };

  // ---------- Run ----------
  const beginRun = (depth: number) => {
    const eng = newRun(player, depth);
    engineRef.current = eng;
    inputRef.current = { ...EMPTY_INPUT };
    setSnapshot(eng.snapshot());
    setShowBag(false);
    setScreen('run');
  };

  const leaveRun = (died: boolean) => {
    const eng = engineRef.current;
    if (eng) {
      const xp = Math.round(eng.floorsClearedCount * (25 + eng.depth * 6));
      setPlayer((p) => {
        const np: PlayerData = {
          ...p,
          spent: { ...p.spent },
          learnedSkills: [...p.learnedSkills],
          loadout: [...p.loadout],
          treeNodes: [...p.treeNodes],
          equipment: { ...p.equipment },
          stash: [...p.stash, ...eng.bag],
        };
        np.gold = p.gold + Math.max(0, eng.goldFound);
        np.bestDepth = Math.max(p.bestDepth, eng.depth);
        gainXp(np, died ? Math.round(xp * 0.5) : xp);
        return np;
      });
    }
    engineRef.current = null;
    setSnapshot(null);
    setShowBag(false);
    setScreen('town');
  };

  const descend = () => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.descend();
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
    if (!eng || item.kind !== 'skillbook' || !item.skillId) return;
    if (eng.player.learnedSkills.includes(item.skillId)) return;
    eng.player.learnedSkills = [...eng.player.learnedSkills, item.skillId];
    eng.bag = eng.bag.filter((x) => x.uid !== item.uid);
    setPlayer({ ...eng.player });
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

  // ---------- Render: run ----------
  if (screen === 'run' && snapshot) {
    const eng = engineRef.current!;
    const hpPct = snapshot.hero ? (snapshot.hero.hp / snapshot.hero.maxHp) * 100 : 0;
    const mpPct = snapshot.hero && snapshot.hero.maxMana ? ((snapshot.hero.mana ?? 0) / snapshot.hero.maxMana) * 100 : 0;
    const unlearned = eng.unlearnedSkills.length;
    return (
      <div className="app run-screen">
        <div className="topbar">
          <div><strong>Depth {snapshot.depth}</strong> · Floor {snapshot.floor}</div>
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
          <div className="controls-row">
            <button onClick={toggleMode} className={snapshot.mode === 'manual' ? 'active' : ''}>
              {snapshot.mode === 'manual' ? 'Manual' : 'Auto'}
            </button>
            <button onClick={togglePause}>{snapshot.paused ? 'Resume' : 'Pause'}</button>
            <button onClick={() => setShowBag((s) => !s)}>Bag [E]</button>
          </div>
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

        {snapshot.floorCleared && !snapshot.dead && (
          <div className="modal-backdrop">
            <div className="modal">
              <h3>Floor {snapshot.floor} cleared</h3>
              <p>You found {snapshot.bag.length} carried item(s). Bag {snapshot.bag.length}/{MAX_BAG}.</p>
              <div className="loot-list">
                {snapshot.bag.length === 0 && <div className="muted">Bag is empty.</div>}
                {snapshot.bag.map((it) => (
                  <ItemRow key={it.uid} item={it} actions={
                    <>
                      {it.kind === 'gear' && <button onClick={() => equipInRun(it)}>Equip</button>}
                      {it.kind === 'skillbook' && !player.learnedSkills.includes(it.skillId ?? '') && (
                        <button onClick={() => learnInRun(it)}>Learn</button>
                      )}
                      <button onClick={() => dismissInRun(it)}>Dismiss</button>
                    </>
                  } />
                ))}
              </div>
              <div className="modal-actions">
                <button className="primary" onClick={descend}>Descend deeper</button>
                <button onClick={() => leaveRun(false)}>Retreat to town</button>
              </div>
              <div className="muted">Deeper = better loot, but death cuts your haul.</div>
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

        {showBag && !snapshot.floorCleared && !snapshot.dead && (
          <div className="modal-backdrop">
            <div className="modal">
              <h3>Run Bag {snapshot.bag.length}/{MAX_BAG}</h3>
              <div className="loot-list">
                {snapshot.bag.length === 0 && <div className="muted">Bag is empty.</div>}
                {snapshot.bag.map((it) => (
                  <ItemRow key={it.uid} item={it} actions={
                    <>
                      {it.kind === 'gear' && <button onClick={() => equipInRun(it)}>Equip</button>}
                      {it.kind === 'skillbook' && !player.learnedSkills.includes(it.skillId ?? '') && (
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
            <h3>Attributes <span className="muted">({player.attrPoints} points)</span></h3>
            <div className="attr-grid">
              {ATTRS.map((k) => {
                const total = 5 + (player.spent[k] ?? 0);
                return (
                  <div key={k} className="attr-card">
                    <div className="attr-head">
                      <strong>{ATTR_LABEL[k]}</strong>
                      <span className="attr-val">{total}</span>
                      <button disabled={player.attrPoints <= 0} onClick={() => allocate(k)}>+</button>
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
                  {it.kind === 'gear' && <button onClick={() => equipFromStash(it.uid)}>Equip</button>}
                  {it.kind === 'skillbook' && !player.learnedSkills.includes(it.skillId ?? '') && (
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
          <h3>Skill Tree <span className="muted">({treePts} points)</span></h3>
          <div className="tree-list">
            {TREE_NODES.map((n) => {
              const owned = player.treeNodes.includes(n.id);
              const locked = n.requires && !player.treeNodes.includes(n.requires);
              return (
                <div key={n.id} className={`tree-node ${owned ? 'owned' : ''} ${locked ? 'locked' : ''}`}>
                  <div>
                    <strong>{n.name}</strong> <span className="muted small">cost {n.cost}{n.requires ? ` · needs ${n.requires}` : ''}</span>
                    <div className="muted small">{n.desc}</div>
                  </div>
                  <button disabled={owned || locked || !canUnlockNode(player, n.id)} onClick={() => unlockNode(n.id)}>
                    {owned ? 'Owned' : 'Learn'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'dungeon' && (
        <div className="panel">
          <h3>Enter a dungeon</h3>
          <div className="depth-picker">
            {Array.from({ length: Math.max(1, player.bestDepth) }, (_, i) => i + 1).map((d) => (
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
    </div>
  );
}
