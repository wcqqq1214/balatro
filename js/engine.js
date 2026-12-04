/* ==========================================================================
 *  小丑牌 · 游戏引擎（纯逻辑，可在 Node 中直接测试）
 *  所有随机数来自 state.rng（可序列化），因此存档可完整复现。
 * ========================================================================== */
(function (root) {
  'use strict';
  const B = root.B;
  const D = B.data;
  const E = (B.engine = {});

  const ANTE_BASE = [0, 300, 800, 2000, 5000, 11000, 20000, 35000, 50000];
  const MAX_ANTE = 8;
  const SAVE_VERSION = 1;

  /* ------------------------------ 随机数 ------------------------------ */
  function hashSeed(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }
  function rand(st) {
    const a = (st.rng = (st.rng + 0x6d2b79f5) | 0);
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function randInt(st, n) { return Math.floor(rand(st) * n); }
  function pick(st, arr) { return arr[randInt(st, arr.length)]; }
  function shuffle(st, arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = randInt(st, i + 1);
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  function chance(st, num, den) { return rand(st) < num / den; }
  function randomSeed() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < 8; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
  }
  function nextUid(st) { return ++st.uid; }
  function fail(msg) { return { ok: false, msg }; }

  /* ------------------------------ 牌组 / 修正 ------------------------------ */
  function baseMods() {
    return {
      hands: 0, discards: 0, handSize: 0,
      jokerSlots: 5, consumableSlots: 2,
      interestCap: 5, discount: 0, rerollDiscount: 0,
      shopJokers: 2, telescope: false,
    };
  }
  function recalcMods(st) {
    const m = baseMods();
    const d = D.DECKS[st.deckId] || {};
    if (d.hands) m.hands += d.hands;
    if (d.discards) m.discards += d.discards;
    if (d.mods) Object.assign(m, d.mods);
    for (const id of st.vouchers) {
      const v = D.VOUCHERS[id];
      if (v) v.apply(m);
    }
    st.mods = m;
    return m;
  }

  function makeCard(st, suit, rank, extra) {
    return Object.assign({
      uid: nextUid(st), suit, rank,
      enhancement: null, edition: null, bonusChips: 0, faceDown: false,
    }, extra || {});
  }
  function cloneCard(st, src) {
    return makeCard(st, src.suit, src.rank, {
      enhancement: src.enhancement, edition: src.edition, bonusChips: src.bonusChips || 0,
    });
  }
  function buildDeck(st) {
    const d = D.DECKS[st.deckId] || {};
    const suits = d.suits || D.SUITS;
    for (const s of suits) {
      for (let r = 2; r <= 14; r++) {
        if (d.noFaces && r >= 11 && r <= 13) continue;
        st.deck.push(makeCard(st, s, r));
      }
    }
  }

  /* ------------------------------ 新的一局 ------------------------------ */
  E.newRun = function (opts) {
    opts = opts || {};
    const seed = (opts.seed || randomSeed()).toUpperCase();
    const st = {
      v: SAVE_VERSION, seed, rng: hashSeed(seed), uid: 0,
      deckId: D.DECKS[opts.deck] ? opts.deck : 'd_red',
      money: 4, ante: 1, blindIndex: 0, round: 0,
      phase: 'select', endless: false,
      deck: [], drawPile: [], hand: [], discardPile: [], played: [],
      jokers: [], consumables: [], vouchers: [], mods: null,
      handsLeft: 0, discardsLeft: 0, handSize: 8,
      roundScore: 0, target: 0, bossActive: null, orbital: 0,
      levels: {}, playedRound: {}, playedRun: {},
      bosses: [], shop: null, shopTagDiscount: 0, lastUsed: null,
      voucherBoughtThisAnte: false,
      pending: { hands: 0, discards: 0, orbital: 0, shopDiscount: 0, freeReroll: false },
      stats: {
        hands: 0, discards: 0, cardsPlayed: 0, cardsDiscarded: 0, cardsDestroyed: 0,
        bestHand: null, moneyEarned: 0, moneySpent: 0, blindsCleared: 0,
        rerolls: 0, consumablesUsed: 0, jokersBought: 0, handsByType: {},
      },
    };
    recalcMods(st);
    st.money += D.DECKS[st.deckId].money || 0;
    buildDeck(st);
    st.bosses = shuffle(st, Object.keys(D.BOSSES)).slice(0, MAX_ANTE);
    const start = D.DECKS[st.deckId].consumables || [];
    for (const kind of start) {
      st.consumables.push({
        uid: nextUid(st), kind,
        id: kind === 'tarot' ? pick(st, Object.keys(D.TAROTS)) : pick(st, Object.keys(D.PLANETS)),
      });
    }
    return st;
  };

  /* ------------------------------ 盲注 ------------------------------ */
  function anteBase(ante) {
    if (ante <= MAX_ANTE) return ANTE_BASE[ante];
    const n = ante - MAX_ANTE;
    return Math.round(50000 * Math.pow(2.2, n) * Math.pow(4, n - 1));
  }
  E.anteBase = anteBase;

  function bossFor(st) {
    while (st.bosses.length < st.ante) st.bosses.push(pick(st, Object.keys(D.BOSSES)));
    return D.BOSSES[st.bosses[st.ante - 1]];
  }
  function bossDisabled(st) { return st.jokers.some((j) => j.id === 'j_chicot'); }

  /** 当前底注（三个盲注之一）的信息 */
  E.blindInfo = function (st, index) {
    const idx = index == null ? st.blindIndex : index;
    const b = D.BLINDS[idx];
    const base = anteBase(st.ante);
    if (idx < 2) {
      return {
        index: idx, id: b.id, name: b.name, desc: b.desc, emoji: idx === 0 ? '🔹' : '🔸',
        target: Math.round(base * b.mult), reward: b.reward, boss: null, palette: b.palette,
      };
    }
    const boss = bossFor(st);
    return {
      index: 2, id: boss.id, name: boss.name, desc: boss.desc, emoji: boss.emoji,
      target: Math.round(base * boss.targetMult), reward: b.reward, boss, palette: boss.palette,
      disabled: bossDisabled(st),
    };
  };

  /** 某个盲注的出牌 / 弃牌 / 手牌上限（info 省略时为当前盲注） */
  E.roundLimits = function (st, info) {
    info = info || E.blindInfo(st);
    const boss = info.boss && !info.disabled ? info.boss : null;
    return {
      hands: Math.max(1, 4 + st.mods.hands + (boss ? boss.handsDelta : 0) + st.pending.hands),
      discards: Math.max(0, 3 + st.mods.discards + (boss ? boss.discardsDelta : 0) + st.pending.discards),
      handSize: Math.max(1, 8 + st.mods.handSize + (boss ? boss.handSizeDelta : 0)),
    };
  };

  E.startBlind = function (st) {
    const info = E.blindInfo(st);
    const boss = info.boss && !info.disabled ? info.boss : null;
    const lim = E.roundLimits(st, info);
    st.round++;
    st.target = info.target;
    st.roundScore = 0;
    st.handsLeft = lim.hands;
    st.discardsLeft = lim.discards;
    st.handSize = lim.handSize;
    st.orbital = st.pending.orbital || 0;
    st.pending.hands = 0; st.pending.discards = 0; st.pending.orbital = 0;
    st.playedRound = {};
    st.hand = []; st.discardPile = []; st.played = [];
    for (const c of st.deck) c.faceDown = false;
    st.drawPile = shuffle(st, st.deck.slice());
    st.phase = 'blind';
    st.bossActive = boss ? boss.id : null;
    st.shop = null;
    for (const j of st.jokers) {
      const d = D.JOKERS[j.id];
      if (d.roundStart) d.roundStart(jokerCtx(st, j));
    }
    E.draw(st);
    return info;
  };

  /** 把牌补到手牌上限，返回新抽到的牌 */
  E.draw = function (st) {
    const drawn = [];
    while (st.hand.length < st.handSize) {
      if (!st.drawPile.length) {
        if (!st.discardPile.length) break;
        st.drawPile = shuffle(st, st.discardPile);
        st.discardPile = [];
      }
      const card = st.drawPile.pop();
      if (st.bossActive === 'b_wheel' && chance(st, 1, 7)) card.faceDown = true;
      st.hand.push(card);
      drawn.push(card);
    }
    return drawn;
  };

  const SUIT_ORDER = { S: 0, H: 1, C: 2, D: 3 };
  E.sortHand = function (st, by) {
    st.hand.sort((a, b) => (by === 'suit'
      ? SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit] || b.rank - a.rank
      : b.rank - a.rank || SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit]));
  };

  /* ------------------------------ 牌型判定 ------------------------------ */
  function straightHigh(cards) {
    const ranks = [];
    for (const c of cards) if (!ranks.includes(c.rank)) ranks.push(c.rank);
    if (ranks.length < 5) return 0;
    const set = new Set(ranks);
    for (let high = 14; high >= 5; high--) {
      let ok = true;
      for (let r = high - 4; r <= high; r++) if (!set.has(r)) { ok = false; break; }
      if (ok) return high;
    }
    if (set.has(14) && set.has(2) && set.has(3) && set.has(4) && set.has(5)) return 5;
    return 0;
  }

  /**
   * 判定一组（1~5 张）牌的最佳牌型。
   * 返回 { type, scoring: [...计分牌], contains: {牌型: bool} }
   */
  E.evaluate = function (cards, opts) {
    const smeared = !!(opts && opts.smeared);
    const ns = cards.filter((c) => c.enhancement !== 'stone');
    const counts = {};
    for (const c of ns) counts[c.rank] = (counts[c.rank] || 0) + 1;
    const groups = Object.keys(counts).map((r) => ({ rank: +r, n: counts[r] }))
      .sort((a, b) => b.n - a.n || b.rank - a.rank);
    const g0 = groups[0] ? groups[0].n : 0;
    const g1 = groups[1] ? groups[1].n : 0;

    let isFlush = ns.length >= 5 && D.SUITS.some((s) =>
      ns.every((c) => D.suitSet(c, smeared).indexOf(s) >= 0));
    const high = ns.length >= 5 ? straightHigh(ns) : 0;
    const isStraight = high > 0;

    const contains = {
      high_card: true,
      pair: g0 >= 2,
      two_pair: g0 >= 2 && g1 >= 2,
      three_kind: g0 >= 3,
      straight: isStraight,
      flush: isFlush,
      full_house: g0 === 3 && g1 === 2,
      four_kind: g0 >= 4,
      straight_flush: isStraight && isFlush,
      royal_flush: isStraight && isFlush && high === 14,
      five_kind: g0 >= 5,
      flush_house: isFlush && g0 === 3 && g1 === 2,
      flush_five: isFlush && g0 >= 5,
    };

    let type;
    if (isFlush && isStraight) type = high === 14 ? 'royal_flush' : 'straight_flush';
    else if (g0 >= 5) type = isFlush ? 'flush_five' : 'five_kind';
    else if (g0 === 4) type = 'four_kind';
    else if (g0 === 3 && g1 === 2) type = isFlush ? 'flush_house' : 'full_house';
    else if (isFlush) type = 'flush';
    else if (isStraight) type = 'straight';
    else if (g0 === 3) type = 'three_kind';
    else if (g0 === 2 && g1 === 2) type = 'two_pair';
    else if (g0 === 2) type = 'pair';
    else type = 'high_card';

    let scoring;
    switch (type) {
      case 'high_card': {
        let top = null;
        for (const c of ns) if (!top || c.rank > top.rank) top = c;
        scoring = top ? [top] : [];
        break;
      }
      case 'pair':
      case 'three_kind':
        scoring = ns.filter((c) => c.rank === groups[0].rank);
        break;
      case 'two_pair':
        scoring = ns.filter((c) => c.rank === groups[0].rank || c.rank === groups[1].rank);
        break;
      default:
        scoring = ns.slice();
    }
    // 石头牌永远计分；保持出牌顺序
    const set = new Set(scoring);
    scoring = cards.filter((c) => set.has(c) || c.enhancement === 'stone');

    return { type, scoring, contains };
  };

  /** 某牌型在当前等级下的基础筹码 / 倍率 */
  E.handStats = function (st, type) {
    const h = D.HANDS[type];
    const base = st.levels[type] || 1;
    const level = base + (st.orbital || 0);
    return {
      level,
      chips: h.chips + h.lvlChips * (level - 1),
      mult: h.mult + h.lvlMult * (level - 1),
    };
  };

  function hasSmeared(st) { return st.jokers.some((j) => j.id === 'j_smeared'); }
  function isDebuffed(st, card) {
    const b = st.bossActive && D.BOSSES[st.bossActive];
    return !!(b && b.debuff && b.debuff(card));
  }

  /** 预览：当前选中的牌会打出什么牌型 */
  E.preview = function (st, ids) {
    const cards = st.hand.filter((c) => ids.includes(c.uid));
    if (!cards.length) return null;
    const ev = E.evaluate(cards, { smeared: hasSmeared(st) });
    const s = E.handStats(st, ev.type);
    let chips = s.chips, mult = s.mult;
    if (st.bossActive === 'b_flint') { chips = Math.ceil(chips / 2); mult = Math.ceil(mult / 2); }
    return {
      type: ev.type, name: D.HANDS[ev.type].name, level: s.level, chips, mult, scoring: ev.scoring,
      debuffed: !!((st.bossActive === 'b_eye' && (st.playedRound[ev.type] || 0) > 0)
        || (st.bossActive === 'b_mouth' && Object.keys(st.playedRound).length > 0 && !st.playedRound[ev.type])),
    };
  };

  /* ------------------------------ 小丑牌解析（含蓝图 / 头脑风暴） ------------------------------ */
  function resolveJoker(st, i, depth) {
    depth = depth || 0;
    if (depth > 8) return null;
    const inst = st.jokers[i];
    if (!inst) return null;
    const d = D.JOKERS[inst.id];
    if (d.id === 'j_blueprint') return resolveJoker(st, i + 1, depth + 1);
    if (d.id === 'j_brainstorm') {
      if (i === 0) return null;
      return resolveJoker(st, 0, depth + 1);
    }
    return { def: d, inst };
  }
  E.resolveJoker = resolveJoker;

  /** 给「非计分阶段」的小丑钩子用的上下文（roundStart / handPlayed / roundEnd …） */
  function jokerCtx(st, inst, steps) {
    const ctx = makeCtx(st, steps || [], {});
    ctx.j = inst; ctx.self = inst; ctx.jokerUid = inst.uid;
    return ctx;
  }

  /* ------------------------------ 计分上下文 ------------------------------ */
  function makeCtx(st, steps, flags) {
    const S = { chips: 0, mult: 0, money: 0 };
    const ctx = {
      state: st, steps, flags, st: S,
      ev: null, played: [], scoring: [],
      j: null, self: null, jokerUid: null,
      shattered: [], destroyed: [],
      chance: (n, d) => chance(st, n, d),
      pick: (arr) => pick(st, arr),
      debuffed: (card) => ctx.allDebuffed || isDebuffed(st, card),
      chips(n) { S.chips += n; steps.push({ t: 'chips', n, chips: S.chips, mult: S.mult, joker: ctx.jokerUid }); },
      mult(n) { S.mult += n; steps.push({ t: 'mult', n, chips: S.chips, mult: S.mult, joker: ctx.jokerUid }); },
      xmult(n) { S.mult *= n; steps.push({ t: 'xmult', n, chips: S.chips, mult: S.mult, joker: ctx.jokerUid }); },
      money(n) { S.money += n; steps.push({ t: 'money', n, money: S.money, joker: ctx.jokerUid }); },
      held(card) { steps.push({ t: 'held', card: card.uid, joker: ctx.jokerUid }); },
      addCard(src) {
        const card = cloneCard(st, src);
        st.deck.push(card);
        steps.push({ t: 'addCard', card: card.uid, from: src.uid });
        for (const j of st.jokers) {
          const d = D.JOKERS[j.id];
          if (d.cardAdded) d.cardAdded(jokerCtx(st, j, steps));
        }
      },
      destroy() { steps.push({ t: 'destroyJoker', joker: ctx.self.uid }); ctx.destroyed.push(ctx.self.uid); },
    };
    return ctx;
  }

  function callHook(st, ctx, i, name, a, b) {
    const r = resolveJoker(st, i);
    if (!r || !r.def[name]) return false;
    ctx.j = r.inst; ctx.self = st.jokers[i]; ctx.jokerUid = st.jokers[i].uid;
    r.def[name](ctx, a, b);
    return true;
  }

  function addChips(ctx, n, src) {
    ctx.st.chips += n;
    ctx.steps.push(Object.assign({ t: 'chips', n, chips: ctx.st.chips, mult: ctx.st.mult }, src));
  }
  function addMult(ctx, n, src) {
    ctx.st.mult += n;
    ctx.steps.push(Object.assign({ t: 'mult', n, chips: ctx.st.chips, mult: ctx.st.mult }, src));
  }
  function mulMult(ctx, n, src) {
    ctx.st.mult *= n;
    ctx.steps.push(Object.assign({ t: 'xmult', n, chips: ctx.st.chips, mult: ctx.st.mult }, src));
  }
  function addMoney(ctx, n, src) {
    ctx.st.money += n;
    ctx.steps.push(Object.assign({ t: 'money', n, money: ctx.st.money }, src));
  }

  function scoreCard(ctx, card, deb, rep) {
    const st = ctx.state, steps = ctx.steps;
    if (deb) { steps.push({ t: 'debuff', card: card.uid }); return; }
    if (rep > 0) steps.push({ t: 'retrigger', card: card.uid, n: rep });
    const src = { card: card.uid };
    let chips = D.rankChips(card) + (card.bonusChips || 0);
    if (card.enhancement === 'bonus') chips += 30;
    if (card.enhancement === 'stone') chips += 50;
    if (chips) addChips(ctx, chips, src);
    else steps.push({ t: 'card', card: card.uid });

    switch (card.enhancement) {
      case 'mult': addMult(ctx, 4, src); break;
      case 'glass':
        mulMult(ctx, 2, src);
        if (chance(st, 1, 4)) ctx.shattered.push(card.uid);
        break;
      case 'lucky':
        if (chance(st, 1, 5)) addMult(ctx, 20, src);
        if (chance(st, 1, 15)) addMoney(ctx, 20, src);
        break;
      default: break;
    }
    if (card.edition === 'foil') addChips(ctx, 50, src);
    else if (card.edition === 'holo') addMult(ctx, 10, src);
    else if (card.edition === 'poly') mulMult(ctx, 1.5, src);

    for (let i = 0; i < st.jokers.length; i++) {
      const mark = steps.length;
      callHook(st, ctx, i, 'card', card);
      if (steps.length > mark) steps.splice(mark, 0, { t: 'joker', joker: st.jokers[i].uid });
    }
  }

  function scoreHeld(ctx, card, deb, rep) {
    if (deb) return;
    const st = ctx.state, steps = ctx.steps;
    if (rep > 0) steps.push({ t: 'retrigger', card: card.uid, n: rep });
    if (card.enhancement === 'steel') mulMult(ctx, 1.5, { card: card.uid });
    for (let i = 0; i < st.jokers.length; i++) {
      const mark = steps.length;
      callHook(st, ctx, i, 'held', card);
      if (steps.length > mark) steps.splice(mark, 0, { t: 'joker', joker: st.jokers[i].uid });
    }
  }

  /* ------------------------------ 出牌 ------------------------------ */
  E.canPlay = function (st, ids) {
    if (st.phase !== 'blind') return fail('现在不能出牌');
    if (st.handsLeft <= 0) return fail('没有出牌次数了');
    if (!ids || !ids.length) return fail('请先选择要打出的牌');
    if (ids.length > 5) return fail('最多打出 5 张牌');
    const cards = st.hand.filter((c) => ids.includes(c.uid));
    if (cards.length !== ids.length) return fail('选中的牌不在手牌中');
    if (st.bossActive === 'b_psychic' && cards.length !== 5) return fail('通灵：必须一次打出 5 张牌');
    return { ok: true, cards };
  };

  /** 第一步：把手牌移到出牌区并算出完整的计分步骤（不改变回合得分） */
  E.beginPlay = function (st, ids) {
    const chk = E.canPlay(st, ids);
    if (!chk.ok) return chk;
    const cards = chk.cards;
    st.handsLeft--;
    st.hand = st.hand.filter((c) => !ids.includes(c.uid));
    st.played = cards;

    const steps = [];
    const flags = { splash: false, smeared: false, noBoss: false };
    const ctx = makeCtx(st, steps, flags);
    for (let i = 0; i < st.jokers.length; i++) callHook(st, ctx, i, 'pre');

    const ev = E.evaluate(cards, { smeared: flags.smeared });
    if (flags.splash) ev.scoring = cards.slice();
    ctx.ev = ev; ctx.played = cards; ctx.scoring = ev.scoring;

    const boss = st.bossActive ? D.BOSSES[st.bossActive] : null;
    const base = E.handStats(st, ev.type);
    let chips = base.chips, mult = base.mult;
    if (boss && boss.id === 'b_flint') { chips = Math.ceil(chips / 2); mult = Math.ceil(mult / 2); }
    ctx.st.chips = chips; ctx.st.mult = mult;
    ctx.allDebuffed = !!(boss && (
      (boss.id === 'b_eye' && (st.playedRound[ev.type] || 0) > 0)
      || (boss.id === 'b_mouth' && Object.keys(st.playedRound).length > 0 && !st.playedRound[ev.type])
    ));

    steps.push({
      t: 'hand', type: ev.type, name: D.HANDS[ev.type].name, level: base.level,
      chips, mult, scoring: ev.scoring.map((c) => c.uid),
    });

    // 1) 打出的计分牌，从左到右
    for (const card of ev.scoring) {
      const deb = ctx.debuffed(card);
      let reps = 1;
      if (!deb) {
        for (let i = 0; i < st.jokers.length; i++) {
          const r = resolveJoker(st, i);
          if (r && r.def.retriggerCard) {
            ctx.j = r.inst; ctx.self = st.jokers[i]; ctx.jokerUid = st.jokers[i].uid;
            if (r.def.retriggerCard(ctx, card)) { reps++; steps.push({ t: 'joker', joker: st.jokers[i].uid }); }
          }
        }
      }
      for (let r = 0; r < reps; r++) scoreCard(ctx, card, deb, r);
    }
    // 2) 手牌中保留的牌，从左到右
    for (const card of st.hand) {
      const deb = isDebuffed(st, card);
      let reps = 1;
      if (!deb) {
        for (let i = 0; i < st.jokers.length; i++) {
          const r = resolveJoker(st, i);
          if (r && r.def.retriggerHeld) {
            ctx.j = r.inst; ctx.self = st.jokers[i]; ctx.jokerUid = st.jokers[i].uid;
            if (r.def.retriggerHeld(ctx, card)) { reps++; steps.push({ t: 'joker', joker: st.jokers[i].uid }); }
          }
        }
      }
      for (let r = 0; r < reps; r++) scoreHeld(ctx, card, deb, r);
    }
    // 3) 小丑牌，从左到右
    for (let i = 0; i < st.jokers.length; i++) {
      const mark = steps.length;
      callHook(st, ctx, i, 'score');
      if (steps.length > mark) steps.splice(mark, 0, { t: 'joker', joker: st.jokers[i].uid });
    }
    // 4) 玻璃牌破碎
    for (const id of ctx.shattered) steps.push({ t: 'shatter', card: id });

    const total = Math.floor(ctx.st.chips * ctx.st.mult);
    steps.push({ t: 'total', chips: ctx.st.chips, mult: ctx.st.mult, total });

    if (boss && boss.id === 'b_tooth' && cards.length) {
      ctx.st.money -= cards.length;
      steps.push({ t: 'money', n: -cards.length, money: ctx.st.money, boss: true });
    }

    return {
      ok: true, eval: ev, steps, total,
      chips: ctx.st.chips, mult: ctx.st.mult,
      moneyDelta: ctx.st.money, shattered: ctx.shattered,
    };
  };

  /** 第二步：把结果写入回合得分、补牌，并判断胜负 */
  E.commitPlay = function (st, res) {
    const ev = res.eval;
    st.roundScore += res.total;
    st.playedRound[ev.type] = (st.playedRound[ev.type] || 0) + 1;
    st.playedRun[ev.type] = (st.playedRun[ev.type] || 0) + 1;
    st.stats.hands++;
    st.stats.handsByType[ev.type] = (st.stats.handsByType[ev.type] || 0) + 1;
    st.stats.cardsPlayed += st.played.length;
    st.money += res.moneyDelta;
    if (!st.stats.bestHand || res.total > st.stats.bestHand.score) {
      st.stats.bestHand = { name: D.HANDS[ev.type].name, score: res.total };
    }

    const played = st.played;
    for (const id of res.shattered) {
      const i = st.deck.findIndex((c) => c.uid === id);
      if (i >= 0) { st.deck.splice(i, 1); st.stats.cardsDestroyed++; }
    }
    for (const c of played) c.faceDown = false;
    st.discardPile.push(...played);
    st.played = [];

    for (const j of st.jokers) {
      const d = D.JOKERS[j.id];
      if (d.handPlayed) d.handPlayed(jokerCtx(st, j));
    }

    let armLevel = null;
    if (st.bossActive === 'b_arm' && (st.levels[ev.type] || 1) > 1) {
      st.levels[ev.type]--;
      armLevel = { type: ev.type, level: st.levels[ev.type] };
    }

    const hooked = [];
    if (st.bossActive === 'b_hook' && st.hand.length) {
      const n = Math.min(2, st.hand.length);
      for (let i = 0; i < n; i++) {
        const idx = randInt(st, st.hand.length);
        const c = st.hand.splice(idx, 1)[0];
        st.discardPile.push(c);
        hooked.push(c);
      }
      st.stats.cardsDiscarded += hooked.length;
    }

    const drawn = E.draw(st);
    const won = st.roundScore >= st.target;
    const lost = !won && st.handsLeft <= 0;
    if (lost) st.phase = 'lost';
    return { played, drawn, hooked, armLevel, won, lost, roundScore: st.roundScore };
  };

  /** 一步完成出牌（测试 / 自动游玩用） */
  E.playHand = function (st, ids) {
    const res = E.beginPlay(st, ids);
    if (!res.ok) return res;
    res.commit = E.commitPlay(st, res);
    return res;
  };

  /* ------------------------------ 弃牌 ------------------------------ */
  E.canDiscard = function (st, ids) {
    if (st.phase !== 'blind') return fail('现在不能弃牌');
    if (st.discardsLeft <= 0) return fail('没有弃牌次数了');
    if (!ids || !ids.length) return fail('请先选择要弃掉的牌');
    if (ids.length > 5) return fail('最多弃掉 5 张牌');
    const cards = st.hand.filter((c) => ids.includes(c.uid));
    if (cards.length !== ids.length) return fail('选中的牌不在手牌中');
    return { ok: true, cards };
  };

  E.discard = function (st, ids) {
    const chk = E.canDiscard(st, ids);
    if (!chk.ok) return chk;
    const cards = chk.cards;
    st.discardsLeft--;
    st.hand = st.hand.filter((c) => !ids.includes(c.uid));
    st.discardPile.push(...cards);
    st.stats.discards++;
    st.stats.cardsDiscarded += cards.length;

    const steps = [];
    const ctx = makeCtx(st, steps, {});
    for (const j of st.jokers) {
      const d = D.JOKERS[j.id];
      if (!d.discard) continue;
      ctx.j = j; ctx.self = j; ctx.jokerUid = j.uid;
      const mark = steps.length;
      d.discard(ctx, cards);
      if (steps.length > mark) steps.splice(mark, 0, { t: 'joker', joker: j.uid });
    }
    st.money += ctx.st.money;
    const drawn = E.draw(st);
    return { ok: true, cards, steps, drawn, money: ctx.st.money };
  };

  /* ------------------------------ 结算 ------------------------------ */
  E.cashOut = function (st) {
    if (st.phase !== 'blind') return fail('不在盲注中');
    const items = [];
    items.push({ label: D.BLINDS[st.blindIndex].name + ' 奖励', n: D.BLINDS[st.blindIndex].reward });
    if (st.handsLeft > 0) items.push({ label: `剩余出牌 ×${st.handsLeft}`, n: st.handsLeft });
    const interest = Math.min(st.mods.interestCap, Math.floor(st.money / 5));
    if (interest > 0) items.push({ label: '利息', n: interest });
    const gold = st.hand.filter((c) => c.enhancement === 'gold' && !isDebuffed(st, c)).length * 3;
    if (gold > 0) items.push({ label: '黄金牌', n: gold });

    const steps = [];
    const ctx = makeCtx(st, steps, {});
    for (const j of st.jokers) {
      const d = D.JOKERS[j.id];
      if (!d.roundEnd) continue;
      ctx.j = j; ctx.self = j; ctx.jokerUid = j.uid;
      const mark = steps.length;
      d.roundEnd(ctx);
      for (let k = mark; k < steps.length; k++) {
        if (steps[k].t === 'money') items.push({ label: d.name, n: steps[k].n, joker: j.uid });
      }
    }
    const total = items.reduce((s, it) => s + it.n, 0);
    st.money += total;
    st.stats.moneyEarned += total;
    st.stats.blindsCleared++;
    st.jokers = st.jokers.filter((j) => !ctx.destroyed.includes(j.uid));
    st.hand = []; st.drawPile = []; st.discardPile = []; st.played = [];
    st.orbital = 0;
    // 回合结束：把出牌 / 弃牌次数恢复为下一回合的数值（商店里显示的是下一盲注的数值）
    st.roundScore = 0; st.target = 0; st.bossActive = false;

    const final = st.ante === MAX_ANTE && st.blindIndex === 2 && !st.endless;
    if (final) {
      st.phase = 'won';
    } else {
      st.phase = 'shop';
      E.openShop(st);
    }
    return { ok: true, items, total, destroyed: ctx.destroyed, final };
  };

  E.continueEndless = function (st) {
    if (st.phase !== 'won') return fail('尚未通关');
    st.endless = true;
    st.phase = 'shop';
    E.openShop(st);
    return { ok: true };
  };

  E.advance = function (st) {
    st.blindIndex++;
    if (st.blindIndex > 2) {
      st.blindIndex = 0;
      st.ante++;
      st.voucherBoughtThisAnte = false;
    }
    st.phase = 'select';
    st.shop = null;
    return { ok: true };
  };

  /* ------------------------------ 标签 ------------------------------ */
  function applyTag(st, tagId, steps) {
    switch (tagId) {
      case 'tag_investment':
        st.money += 10; st.stats.moneyEarned += 10;
        steps.push({ t: 'money', n: 10 });
        break;
      case 'tag_charm': st.pending.shopDiscount = 0.5; break;
      case 'tag_meteor': {
        const types = shuffle(st, D.HAND_ORDER.slice()).slice(0, 3);
        for (const h of types) {
          st.levels[h] = (st.levels[h] || 1) + 1;
          steps.push({ t: 'levelup', hands: [h], level: st.levels[h] });
        }
        break;
      }
      case 'tag_handy': st.pending.hands = 2; break;
      case 'tag_garbage': st.pending.discards = 2; break;
      case 'tag_reroll': st.pending.freeReroll = true; break;
      case 'tag_orbital': st.pending.orbital = 2; break;
      default: break;
    }
  }
  E.skipBlind = function (st) {
    if (st.phase !== 'select') return fail('现在不能跳过');
    if (st.blindIndex >= 2) return fail('Boss 盲注不能跳过');
    const tagId = pick(st, Object.keys(D.TAGS));
    const steps = [];
    applyTag(st, tagId, steps);
    E.advance(st);
    return { ok: true, tag: D.TAGS[tagId], steps };
  };

  /* ------------------------------ 商店 ------------------------------ */
  function rollRarity(st) {
    const total = D.JOKER_LIST.reduce((s, j) => s + D.RARITY_INFO[j.rarity].weight, 0);
    let r = rand(st) * total;
    for (const key of Object.keys(D.RARITY_INFO)) {
      r -= D.RARITY_INFO[key].weight;
      if (r <= 0) return key;
    }
    return 'common';
  }
  function rollJokerId(st, exclude) {
    for (let tries = 0; tries < 50; tries++) {
      const rarity = rollRarity(st);
      const pool = D.JOKER_LIST.filter((j) => j.rarity === rarity && !exclude.includes(j.id));
      if (pool.length) return pick(st, pool).id;
    }
    const pool = D.JOKER_LIST.filter((j) => !exclude.includes(j.id));
    return pool.length ? pick(st, pool).id : null;
  }
  function rollEdition(st) {
    const r = rand(st);
    if (r < 0.01) return 'poly';
    if (r < 0.03) return 'holo';
    if (r < 0.06) return 'foil';
    return null;
  }
  function price(st, base) {
    const d = Math.min(0.75, st.mods.discount + (st.shopTagDiscount || 0));
    return Math.max(1, Math.floor(base * (1 - d)));
  }
  E.price = price;

  function rollShopJokers(st) {
    const shop = st.shop;
    const exclude = st.jokers.map((j) => j.id).concat(shop.jokers.map((j) => j.id));
    const n = Math.max(2, st.mods.shopJokers);
    shop.jokers = [];
    for (let i = 0; i < n; i++) {
      const id = rollJokerId(st, exclude);
      if (!id) break;
      exclude.push(id);
      const def = D.JOKERS[id];
      const edition = rollEdition(st);
      const base = def.cost + (edition === 'foil' ? 2 : edition === 'holo' ? 3 : edition === 'poly' ? 5 : 0);
      shop.jokers.push({
        uid: nextUid(st), id, edition, state: def.state(), cost: price(st, base),
      });
    }
  }
  function rollShopConsumables(st) {
    const shop = st.shop;
    const exclude = [];
    shop.consumables = [];
    const kinds = ['tarot', 'planet'];
    if (st.mods.telescope) kinds.push('planet');
    for (const kind of kinds) {
      const table = kind === 'tarot' ? D.TAROTS : D.PLANETS;
      const pool = Object.keys(table).filter((id) => !exclude.includes(id));
      const id = pick(st, pool);
      exclude.push(id);
      shop.consumables.push({ uid: nextUid(st), kind, id, cost: price(st, table[id].cost) });
    }
  }
  function rollVoucher(st) {
    const pool = Object.keys(D.VOUCHERS).filter((id) => !st.vouchers.includes(id));
    if (!pool.length) return null;
    const id = pick(st, pool);
    return { uid: nextUid(st), kind: 'voucher', id, cost: price(st, D.VOUCHERS[id].cost) };
  }

  E.openShop = function (st) {
    const shop = {
      jokers: [], consumables: [], voucher: null,
      rerollCost: Math.max(0, 5 - st.mods.rerollDiscount),
      rerolls: 0, freeRerolls: 0,
    };
    st.shop = shop;
    st.shopTagDiscount = st.pending.shopDiscount || 0;
    st.pending.shopDiscount = 0;
    if (st.pending.freeReroll) { shop.freeRerolls = 99; st.pending.freeReroll = false; }
    if (st.jokers.some((j) => j.id === 'j_chaos')) shop.freeRerolls += 1;
    rollShopJokers(st);
    rollShopConsumables(st);
    shop.voucher = st.voucherBoughtThisAnte ? null : rollVoucher(st);
    return shop;
  };

  E.rerollCost = function (st) {
    const shop = st.shop;
    if (!shop) return 0;
    return shop.freeRerolls > 0 ? 0 : shop.rerollCost + shop.rerolls;
  };

  E.reroll = function (st) {
    const shop = st.shop;
    if (st.phase !== 'shop' || !shop) return fail('不在商店中');
    const cost = E.rerollCost(st);
    if (st.money < cost) return fail('金钱不足');
    if (shop.freeRerolls > 0) shop.freeRerolls--;
    st.money -= cost;
    st.stats.moneySpent += cost;
    shop.rerolls++;
    st.stats.rerolls++;
    rollShopJokers(st);
    rollShopConsumables(st);
    return { ok: true, cost };
  };

  E.buy = function (st, kind, index) {
    const shop = st.shop;
    if (st.phase !== 'shop' || !shop) return fail('不在商店中');
    const item = kind === 'voucher' ? shop.voucher : kind === 'joker' ? shop.jokers[index] : kind === 'consumable' ? shop.consumables[index] : null;
    if (!item) return fail('商品不存在');
    if (kind === 'joker' && st.jokers.length >= st.mods.jokerSlots) return fail('小丑牌栏位已满');
    if (kind === 'consumable' && st.consumables.length >= st.mods.consumableSlots) return fail('消耗牌栏位已满');
    if (st.money < item.cost) return fail('金钱不足');
    st.money -= item.cost;
    st.stats.moneySpent += item.cost;
    if (kind === 'joker') {
      shop.jokers.splice(index, 1);
      st.jokers.push({ uid: item.uid, id: item.id, edition: item.edition, state: item.state, cost: item.cost });
      st.stats.jokersBought++;
    } else if (kind === 'consumable') {
      shop.consumables.splice(index, 1);
      st.consumables.push({ uid: item.uid, kind: item.kind, id: item.id });
    } else {
      shop.voucher = null;
      st.vouchers.push(item.id);
      st.voucherBoughtThisAnte = true;
      recalcMods(st);
    }
    return { ok: true, item, kind };
  };

  E.sellJoker = function (st, index) {
    const j = st.jokers[index];
    if (!j) return fail('没有这个小丑牌');
    const value = D.sellValue(j);
    st.jokers.splice(index, 1);
    st.money += value;
    return { ok: true, value, joker: j };
  };

  E.moveJoker = function (st, from, to) {
    if (from < 0 || from >= st.jokers.length || to < 0 || to >= st.jokers.length) return fail('位置无效');
    const j = st.jokers.splice(from, 1)[0];
    st.jokers.splice(to, 0, j);
    return { ok: true };
  };

  /* ------------------------------ 消耗牌 ------------------------------ */
  function consumableCtx(st, steps) {
    const S = { money: 0 };
    const ctx = {
      state: st, steps,
      chance: (n, d) => chance(st, n, d),
      pick: (arr) => pick(st, arr),
      rollJoker: () => rollJokerId(st, st.jokers.map((j) => j.id)),
      money(n) { S.money += n; steps.push({ t: 'money', n, money: st.money + S.money }); },
      enhance(card, enh) { card.enhancement = enh; steps.push({ t: 'enhance', card: card.uid, enh }); },
      setSuit(card, suit) { card.suit = suit; steps.push({ t: 'suit', card: card.uid, suit }); },
      rankUp(card) {
        card.rank = card.rank === 14 ? 2 : card.rank + 1;
        steps.push({ t: 'rank', card: card.uid, rank: card.rank });
      },
      cloneInto(dst, src) {
        dst.suit = src.suit; dst.rank = src.rank;
        dst.enhancement = src.enhancement; dst.edition = src.edition;
        dst.bonusChips = src.bonusChips || 0;
        steps.push({ t: 'clone', card: dst.uid, from: src.uid });
      },
      destroyCard(card) {
        const i = st.deck.findIndex((c) => c.uid === card.uid);
        if (i >= 0) { st.deck.splice(i, 1); st.stats.cardsDestroyed++; }
        steps.push({ t: 'destroy', card: card.uid });
        for (const j of st.jokers) {
          const d = D.JOKERS[j.id];
          if (d.cardDestroyed) {
            d.cardDestroyed(jokerCtx(st, j, steps), card);
            steps.push({ t: 'joker', joker: j.uid });
          }
        }
      },
      addConsumable(kind, id) {
        if (st.consumables.length >= st.mods.consumableSlots) { steps.push({ t: 'fail', msg: '消耗牌栏位已满' }); return; }
        const inst = { uid: nextUid(st), kind, id };
        st.consumables.push(inst);
        steps.push({ t: 'addConsumable', uid: inst.uid, kind, id });
      },
      addJoker(id) {
        const def = D.JOKERS[id];
        const inst = { uid: nextUid(st), id, edition: null, state: def.state(), cost: def.cost };
        st.jokers.push(inst);
        steps.push({ t: 'addJoker', uid: inst.uid, id });
      },
      edition(j, ed) { j.edition = ed; steps.push({ t: 'edition', joker: j.uid, ed }); },
      fail(msg) { steps.push({ t: 'fail', msg }); },
      levelUp(hands) {
        for (const h of hands) {
          st.levels[h] = (st.levels[h] || 1) + 1;
          steps.push({ t: 'levelup', hands: [h], level: st.levels[h] });
        }
      },
    };
    ctx.S = S;
    return ctx;
  }

  E.useConsumable = function (st, index, ids) {
    const inst = st.consumables[index];
    if (!inst) return fail('没有这张消耗牌');
    if (st.phase !== 'blind' && st.phase !== 'shop') return fail('现在不能使用');
    const def = inst.kind === 'planet' ? D.PLANETS[inst.id] : D.TAROTS[inst.id];
    const steps = [];
    const ctx = consumableCtx(st, steps);
    if (def.canUse && !def.canUse(ctx)) return fail('现在无法使用');
    let cards = [];
    if (def.needs) {
      if (st.phase !== 'blind') return fail('需要先进入盲注，有手牌时才能使用');
      if (!ids || !ids.length) return fail('请先选择要作用的牌');
      if (ids.length < def.needs.min) return fail(`需要选择 ${def.needs.min} 张牌`);
      cards = st.hand.filter((c) => ids.includes(c.uid)).slice(0, def.needs.max);
      if (cards.length !== Math.min(ids.length, def.needs.max)) return fail('选中的牌不在手牌中');
    }
    st.consumables.splice(index, 1);
    if (inst.kind === 'planet') ctx.levelUp(def.hands);
    else def.use(ctx, cards);

    st.money += ctx.S.money;
    st.lastUsed = { kind: inst.kind, id: inst.id };
    st.stats.consumablesUsed++;
    return { ok: true, steps, kind: inst.kind, id: inst.id };
  };

  /* ------------------------------ 存档 ------------------------------ */
  E.save = function (st) { return JSON.stringify(st); };
  E.load = function (json) {
    try {
      const st = typeof json === 'string' ? JSON.parse(json) : json;
      if (!st || st.v !== SAVE_VERSION || !Array.isArray(st.deck)) return null;
      recalcMods(st);
      return st;
    } catch (err) {
      return null;
    }
  };

  /* ------------------------------ 导出 ------------------------------ */
  B.engine = E;
  E.SAVE_VERSION = SAVE_VERSION;
  E.MAX_ANTE = MAX_ANTE;
  E.rand = rand;
  E.randInt = randInt;
  E.pick = pick;
  E.shuffle = shuffle;
  E.chance = chance;
  E.randomSeed = randomSeed;
  E.makeCard = makeCard;
  E.isDebuffed = isDebuffed;
  E.hasSmeared = hasSmeared;
  E.recalcMods = recalcMods;
})(typeof window !== 'undefined' ? window : globalThis);
