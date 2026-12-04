/* ==========================================================================
 *  小丑牌 · 数据定义（纯数据 + 效果钩子，不依赖 DOM）
 * ========================================================================== */
(function (root) {
  'use strict';
  const B = (root.B = root.B || {});

  /* ------------------------------ 基础常量 ------------------------------ */
  const SUITS = ['S', 'H', 'D', 'C'];
  const SUIT_INFO = {
    S: { name: '黑桃', sym: '♠', color: 'black' },
    H: { name: '红桃', sym: '♥', color: 'red' },
    D: { name: '方块', sym: '♦', color: 'red' },
    C: { name: '梅花', sym: '♣', color: 'black' },
  };
  const RANK_NAMES = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
  function rankName(r) { return RANK_NAMES[r] || String(r); }
  function cardName(c) {
    if (c.enhancement === 'stone') return '石头牌';
    return rankName(c.rank) + SUIT_INFO[c.suit].sym;
  }

  function isFace(card) { return card.rank >= 11 && card.rank <= 13; }
  function rankChips(card) {
    if (card.enhancement === 'stone') return 0;
    if (card.rank === 14) return 11;
    return Math.min(card.rank, 10);
  }
  /** 这张牌是否算作某种花色（万能牌 = 全部；模糊小丑 = 红黑合并） */
  function hasSuit(card, suit, smeared) {
    if (card.enhancement === 'stone') return false;
    if (card.enhancement === 'wild') return true;
    let s = card.suit;
    if (smeared) s = s === 'H' || s === 'D' ? 'H' : 'S';
    return s === suit;
  }
  /** 用于同花判定：这张牌实际算的花色集合 */
  function suitSet(card, smeared) {
    if (card.enhancement === 'stone') return [];
    if (card.enhancement === 'wild') return smeared ? ['H', 'S'] : SUITS.slice();
    if (smeared) return [card.suit === 'H' || card.suit === 'D' ? 'H' : 'S'];
    return [card.suit];
  }

  /* ------------------------------ 牌型 ------------------------------ */
  const HAND_ORDER = [
    'high_card', 'pair', 'two_pair', 'three_kind', 'straight', 'flush',
    'full_house', 'four_kind', 'straight_flush', 'royal_flush',
    'five_kind', 'flush_house', 'flush_five',
  ];
  const HANDS = {
    high_card:      { name: '高牌',       chips: 5,   mult: 1,  lvlChips: 10, lvlMult: 1, example: 'A♠ 9♥ 7♦ 5♣ 2♠' },
    pair:           { name: '对子',       chips: 10,  mult: 2,  lvlChips: 15, lvlMult: 1, example: 'K♠ K♥ 9♦ 5♣ 2♠' },
    two_pair:       { name: '两对',       chips: 20,  mult: 2,  lvlChips: 20, lvlMult: 1, example: 'K♠ K♥ 9♦ 9♣ 2♠' },
    three_kind:     { name: '三条',       chips: 30,  mult: 3,  lvlChips: 20, lvlMult: 2, example: 'K♠ K♥ K♦ 5♣ 2♠' },
    straight:       { name: '顺子',       chips: 30,  mult: 4,  lvlChips: 30, lvlMult: 3, example: '10♠ 9♥ 8♦ 7♣ 6♠' },
    flush:          { name: '同花',       chips: 35,  mult: 4,  lvlChips: 15, lvlMult: 2, example: 'A♥ J♥ 9♥ 5♥ 2♥' },
    full_house:     { name: '葫芦',       chips: 40,  mult: 4,  lvlChips: 25, lvlMult: 2, example: 'K♠ K♥ K♦ 9♣ 9♠' },
    four_kind:      { name: '四条',       chips: 60,  mult: 7,  lvlChips: 30, lvlMult: 3, example: 'K♠ K♥ K♦ K♣ 2♠' },
    straight_flush: { name: '同花顺',     chips: 100, mult: 8,  lvlChips: 40, lvlMult: 4, example: '10♠ 9♠ 8♠ 7♠ 6♠' },
    royal_flush:    { name: '皇家同花顺', chips: 100, mult: 8,  lvlChips: 40, lvlMult: 4, example: 'A♠ K♠ Q♠ J♠ 10♠' },
    five_kind:      { name: '五条',       chips: 120, mult: 12, lvlChips: 35, lvlMult: 3, example: 'K♠ K♥ K♦ K♣ K♠' },
    flush_house:    { name: '同花葫芦',   chips: 140, mult: 14, lvlChips: 40, lvlMult: 4, example: 'K♥ K♥ K♥ 9♥ 9♥' },
    flush_five:     { name: '同花五条',   chips: 160, mult: 16, lvlChips: 35, lvlMult: 3, example: 'K♥ K♥ K♥ K♥ K♥' },
  };
  HAND_ORDER.forEach((id, i) => { HANDS[id].id = id; HANDS[id].order = i; });

  /* ------------------------------ 强化 / 版本 ------------------------------ */
  const ENHANCEMENTS = {
    bonus: { name: '奖励牌', short: '+30', desc: '+30 筹码' },
    mult:  { name: '倍率牌', short: '+4',  desc: '+4 倍率' },
    wild:  { name: '万能牌', short: '★',   desc: '视为所有花色' },
    glass: { name: '玻璃牌', short: '×2',  desc: '×2 倍率\n1/4 概率破碎' },
    steel: { name: '钢铁牌', short: '×1.5', desc: '在手牌中时 ×1.5 倍率' },
    stone: { name: '石头牌', short: '+50', desc: '+50 筹码\n没有点数与花色' },
    gold:  { name: '黄金牌', short: '$3',  desc: '回合结束时在手牌中 +$3' },
    lucky: { name: '幸运牌', short: '🍀', desc: '1/5 概率 +20 倍率\n1/15 概率 +$20' },
  };
  const EDITIONS = {
    foil: { name: '闪箔', desc: '+50 筹码' },
    holo: { name: '全息', desc: '+10 倍率' },
    poly: { name: '多彩', desc: '×1.5 倍率' },
  };

  /* ------------------------------ 小丑牌 ------------------------------ */
  const JOKERS = {};
  const C = 'common', U = 'uncommon', R = 'rare', L = 'legendary';
  function joker(id, name, emoji, rarity, cost, hooks) {
    JOKERS[id] = Object.assign({ id, name, emoji, rarity, cost, state: () => ({}) }, hooks);
  }
  const MULT = '倍率', CHIPS = '筹码';

  function suitJoker(id, name, emoji, suit) {
    joker(id, name, emoji, C, 4, {
      card(c, card) { if (hasSuit(card, suit, c.flags.smeared)) c.mult(3); },
      desc: () => `打出的 ${SUIT_INFO[suit].sym} 每张 +3 ${MULT}`,
    });
  }
  function containsJoker(id, name, emoji, type, kind, n) {
    joker(id, name, emoji, C, 4, {
      score(c) { if (c.ev.contains[type]) c[kind](n); },
      desc: () => `打出的牌型包含${HANDS[type].name}时\n+${n} ${kind === 'chips' ? CHIPS : MULT}`,
    });
  }

  suitJoker('j_greedy', '贪婪小丑', '💎', 'D');
  suitJoker('j_lusty', '色欲小丑', '❤️', 'H');
  suitJoker('j_wrathful', '暴怒小丑', '🔥', 'S');
  suitJoker('j_gluttonous', '暴食小丑', '🍔', 'C');

  containsJoker('j_jolly', '欢乐小丑', '😄', 'pair', 'mult', 8);
  containsJoker('j_zany', '滑稽小丑', '🤪', 'three_kind', 'mult', 12);
  containsJoker('j_mad', '疯狂小丑', '😠', 'two_pair', 'mult', 10);
  containsJoker('j_crazy', '狂热小丑', '🤯', 'straight', 'mult', 12);
  containsJoker('j_droll', '古怪小丑', '🤡', 'flush', 'mult', 10);
  containsJoker('j_sly', '狡猾小丑', '😼', 'pair', 'chips', 50);
  containsJoker('j_wily', '诡计小丑', '🦊', 'three_kind', 'chips', 100);
  containsJoker('j_clever', '聪慧小丑', '🧠', 'two_pair', 'chips', 80);
  containsJoker('j_devious', '迂回小丑', '🐍', 'straight', 'chips', 100);
  containsJoker('j_crafty', '灵巧小丑', '🛠️', 'flush', 'chips', 80);

  joker('j_joker', '小丑', '🃏', C, 2, {
    score(c) { c.mult(4); },
    desc: () => `+4 ${MULT}`,
  });
  joker('j_half', '半张小丑', '🌗', C, 5, {
    score(c) { if (c.played.length <= 3) c.mult(20); },
    desc: () => `打出的牌不超过 3 张时\n+20 ${MULT}`,
  });
  joker('j_banner', '旗帜', '🚩', C, 5, {
    score(c) { if (c.state.discardsLeft > 0) c.chips(30 * c.state.discardsLeft); },
    desc: () => `每剩余 1 次弃牌 +30 ${CHIPS}`,
  });
  joker('j_mystic_summit', '神秘之巅', '🏔️', C, 5, {
    score(c) { if (c.state.discardsLeft === 0) c.mult(15); },
    desc: () => `弃牌次数为 0 时\n+15 ${MULT}`,
  });
  joker('j_abstract', '抽象小丑', '🎨', C, 4, {
    score(c) { c.mult(3 * c.state.jokers.length); },
    desc: () => `每个小丑 +3 ${MULT}`,
  });
  joker('j_raised_fist', '举起的拳头', '✊', C, 5, {
    score(c) {
      let low = null;
      for (const card of c.state.hand) {
        if (card.enhancement === 'stone') continue;
        if (!low || card.rank < low.rank) low = card;
      }
      if (low) { c.held(low); c.mult(rankChips(low) * 2); }
    },
    desc: () => `手牌中点数最小的牌\n点数 ×2 加入${MULT}`,
  });
  joker('j_blue', '蓝色小丑', '🐳', C, 5, {
    score(c) { const n = c.state.drawPile.length; if (n > 0) c.chips(2 * n); },
    desc: () => `牌堆中每剩余 1 张牌\n+2 ${CHIPS}`,
  });
  joker('j_faceless', '无面小丑', '👤', C, 4, {
    discard(c, cards) { if (cards.length >= 3 && cards.every(isFace)) c.money(5); },
    desc: () => `一次弃掉 3 张或更多人头牌\n+$5`,
  });
  joker('j_gros_michel', '大麦克香蕉', '🍌', C, 5, {
    state: () => ({ odds: 6 }),
    score(c) { c.mult(15); },
    roundEnd(c) { if (c.chance(1, c.j.state.odds)) c.destroy(); },
    desc: (j) => `+15 ${MULT}\n回合结束时 1/${j.state.odds} 概率消失`,
  });
  joker('j_even_steven', '偶数史蒂文', '🎯', C, 4, {
    card(c, card) { if (card.enhancement !== 'stone' && card.rank <= 10 && card.rank % 2 === 0) c.mult(4); },
    desc: () => `打出的偶数牌（10 8 6 4 2）\n每张 +4 ${MULT}`,
  });
  joker('j_odd_todd', '奇数托德', '🎲', C, 4, {
    card(c, card) { if (card.enhancement !== 'stone' && card.rank % 2 === 1) c.chips(31); },
    desc: () => `打出的奇数牌（A 9 7 5 3）\n每张 +31 ${CHIPS}`,
  });
  joker('j_scholar', '学者', '📖', C, 4, {
    card(c, card) { if (card.enhancement !== 'stone' && card.rank === 14) { c.chips(20); c.mult(4); } },
    desc: () => `打出的 A\n+20 ${CHIPS}，+4 ${MULT}`,
  });
  joker('j_chaos', '混沌小丑', '🎪', C, 4, {
    desc: () => `每次进入商店\n免费重掷 1 次`,
  });

  /* --- 罕见 --- */
  joker('j_egg', '蛋', '🥚', U, 4, {
    state: () => ({ sell: 0 }),
    roundEnd(c) { c.j.state.sell += 20; },
    sellValue: (j) => 2 + j.state.sell,
    desc: (j) => `每回合结束 售价 +$20\n当前售价 $${2 + j.state.sell}`,
  });
  joker('j_golden', '黄金小丑', '🪙', U, 6, {
    roundEnd(c) { c.money(4); },
    desc: () => `每回合结束 +$4`,
  });
  joker('j_to_the_moon', '登月', '🌙', U, 5, {
    roundEnd(c) { const n = Math.floor(c.state.money / 5); if (n > 0) c.money(n); },
    desc: () => `每回合结束\n每持有 $5 获得 $1`,
  });
  joker('j_bull', '公牛', '🐂', U, 6, {
    score(c) { const n = c.state.money; if (n > 0) c.chips(2 * n); },
    desc: () => `每持有 $1\n+2 ${CHIPS}`,
  });
  joker('j_bootstraps', '鞋带', '👢', U, 7, {
    score(c) { const n = Math.floor(c.state.money / 5); if (n > 0) c.mult(2 * n); },
    desc: () => `每持有 $5\n+2 ${MULT}`,
  });
  joker('j_supernova', '超新星', '💥', U, 5, {
    score(c) { c.mult((c.state.playedRun[c.ev.type] || 0) + 1); },
    desc: () => `牌型每打出过 1 次\n+1 ${MULT}`,
  });
  joker('j_ride_the_bus', '搭巴士', '🚌', U, 6, {
    state: () => ({ mult: 0 }),
    roundStart(c) { c.j.state.mult = 0; },
    score(c) {
      c.mult(c.j.state.mult);
      const face = c.scoring.some((card) => isFace(card) && !c.debuffed(card));
      c.j.state.mult = face ? 0 : c.j.state.mult + 1;
    },
    desc: (j) => `连续打出不含人头牌的手牌\n每次 +1 ${MULT}（当前 +${j.state.mult}）`,
  });
  joker('j_blackboard', '黑板', '🏫', U, 6, {
    score(c) {
      const hand = c.state.hand;
      if (hand.length > 0 && hand.every((card) => hasSuit(card, 'S', c.flags.smeared) || hasSuit(card, 'C', c.flags.smeared))) c.xmult(3);
    },
    desc: () => `手牌全是 ♠ 或 ♣ 时\n×3 ${MULT}`,
  });
  joker('j_card_sharp', '老千', '🗡️', U, 6, {
    score(c) { if ((c.state.playedRound[c.ev.type] || 0) > 0) c.xmult(3); },
    desc: () => `本回合已打出过该牌型时\n×3 ${MULT}`,
  });
  joker('j_popcorn', '爆米花', '🍿', U, 5, {
    state: () => ({ mult: 20 }),
    score(c) { c.mult(c.j.state.mult); },
    handPlayed(c) { c.j.state.mult = Math.max(0, c.j.state.mult - 4); },
    desc: (j) => `+${j.state.mult} ${MULT}\n每打出一手牌 -4 ${MULT}`,
  });
  joker('j_ice_cream', '冰淇淋', '🍦', U, 5, {
    state: () => ({ chips: 100 }),
    score(c) { c.chips(c.j.state.chips); },
    handPlayed(c) { c.j.state.chips = Math.max(0, c.j.state.chips - 5); },
    desc: (j) => `+${j.state.chips} ${CHIPS}\n每打出一手牌 -5 ${CHIPS}`,
  });
  joker('j_fibonacci', '斐波那契', '🐚', U, 8, {
    card(c, card) { if (card.enhancement !== 'stone' && [14, 2, 3, 5, 8].includes(card.rank)) c.mult(8); },
    desc: () => `打出的 A 2 3 5 8\n每张 +8 ${MULT}`,
  });
  joker('j_steel', '钢铁小丑', '⚙️', U, 7, {
    score(c) {
      const n = c.state.deck.filter((card) => card.enhancement === 'steel').length;
      if (n > 0) c.xmult(1 + 0.2 * n);
    },
    desc: (j, state) => {
      const n = state.deck.filter((card) => card.enhancement === 'steel').length;
      return `牌组中每张钢铁牌\n×0.2 ${MULT}（当前 ×${(1 + 0.2 * n).toFixed(1)}）`;
    },
  });
  joker('j_hologram', '全息小丑', '🔮', U, 7, {
    state: () => ({ xmult: 1 }),
    score(c) { if (c.j.state.xmult > 1) c.xmult(c.j.state.xmult); },
    cardAdded(c) { c.j.state.xmult += 0.25; },
    desc: (j) => `牌组每新增 1 张牌\n×0.25 ${MULT}（当前 ×${j.state.xmult.toFixed(2)}）`,
  });
  joker('j_business', '名片', '💼', U, 4, {
    card(c, card) { if (isFace(card) && c.chance(1, 2)) c.money(2); },
    desc: () => `打出的人头牌\n1/2 概率 +$2`,
  });
  joker('j_smeared', '模糊小丑', '🖌️', U, 6, {
    pre(c) { c.flags.smeared = true; },
    desc: () => `♥ 和 ♦ 都视为 ♥\n♠ 和 ♣ 都视为 ♠`,
  });

  /* --- 稀有 --- */
  joker('j_blueprint', '蓝图', '📐', R, 10, {
    desc: () => `复制右侧小丑的能力`,
  });
  joker('j_brainstorm', '头脑风暴', '💡', R, 10, {
    desc: () => `复制最左侧小丑的能力`,
  });
  joker('j_cavendish', '卡文迪许香蕉', '🍌', R, 4, {
    score(c) { c.xmult(3); },
    desc: () => `×3 ${MULT}`,
  });
  joker('j_sock_buskin', '袜子与布鞋', '🧦', R, 6, {
    retriggerCard(c, card) { return isFace(card); },
    desc: () => `重触发打出的所有人头牌`,
  });
  joker('j_hack', '黑客', '💻', R, 6, {
    retriggerCard(c, card) { return card.rank >= 2 && card.rank <= 5; },
    desc: () => `重触发打出的 2 3 4 5`,
  });
  joker('j_dusk', '黄昏', '🌆', R, 7, {
    retriggerCard(c) { return c.state.handsLeft === 0; },
    desc: () => `本回合最后一手牌\n重触发所有打出的牌`,
  });
  joker('j_mime', '默剧', '🤫', R, 5, {
    retriggerHeld() { return true; },
    desc: () => `重触发手牌中所有牌的能力`,
  });
  joker('j_splash', '水花', '💦', R, 3, {
    pre(c) { c.flags.splash = true; },
    desc: () => `打出的每张牌都参与计分`,
  });
  joker('j_photograph', '照片', '📷', R, 5, {
    state: () => ({ used: false }),
    pre(c) { c.j.state.used = false; },
    card(c, card) {
      if (isFace(card) && !c.j.state.used) { c.j.state.used = true; c.xmult(2); }
    },
    desc: () => `打出的第一张人头牌\n×2 ${MULT}`,
  });
  joker('j_baron', '男爵', '👑', R, 8, {
    held(c, card) { if (card.enhancement !== 'stone' && card.rank === 13) c.xmult(1.5); },
    desc: () => `手牌中每张 K\n×1.5 ${MULT}`,
  });
  joker('j_shoot_the_moon', '射月', '🌕', R, 5, {
    held(c, card) { if (card.enhancement !== 'stone' && card.rank === 12) c.mult(13); },
    desc: () => `手牌中每张 Q\n+13 ${MULT}`,
  });
  joker('j_baseball', '棒球卡', '⚾', R, 8, {
    score(c) {
      const n = c.state.jokers.filter((j) => JOKERS[j.id].rarity === R).length;
      if (n > 0) c.xmult(Math.pow(1.5, n));
    },
    desc: () => `每个稀有小丑\n×1.5 ${MULT}`,
  });
  joker('j_dna', 'DNA', '🧬', R, 8, {
    state: () => ({ used: false }),
    roundStart(c) { c.j.state.used = false; },
    score(c) {
      if (c.j.state.used || !c.played.length) return;
      c.j.state.used = true;
      c.addCard(c.played[0]);
    },
    desc: () => `每回合第一手牌\n将第一张牌复制加入牌组`,
  });

  /* --- 传说 --- */
  joker('j_triboulet', '宫廷弄臣', '⚜️', L, 20, {
    card(c, card) { if (card.enhancement !== 'stone' && (card.rank === 11 || card.rank === 13)) c.xmult(2); },
    desc: () => `打出的 J 和 K\n每张 ×2 ${MULT}`,
  });
  joker('j_canio', '卡尼奥', '🎭', L, 20, {
    state: () => ({ xmult: 1 }),
    score(c) { c.xmult(c.j.state.xmult); },
    cardDestroyed(c, card) { if (isFace(card)) c.j.state.xmult += 1; },
    desc: (j) => `×${j.state.xmult} ${MULT}\n每摧毁一张人头牌 +1`,
  });
  joker('j_yorick', '约里克', '💀', L, 20, {
    state: () => ({ xmult: 1, n: 0 }),
    score(c) { c.xmult(c.j.state.xmult); },
    discard(c, cards) {
      const s = c.j.state;
      s.n += cards.length;
      while (s.n >= 2) { s.n -= 2; s.xmult += 1; }
    },
    desc: (j) => `×${j.state.xmult} ${MULT}\n每弃掉 2 张牌 +1`,
  });
  joker('j_chicot', '希科', '🎺', L, 20, {
    pre(c) { c.flags.noBoss = true; },
    desc: () => `Boss 盲注的效果无效`,
  });

  const JOKER_LIST = Object.keys(JOKERS).map((k) => JOKERS[k]);
  const RARITY_INFO = {
    common:    { name: '普通', weight: 70, color: '#8fa3c8' },
    uncommon:  { name: '罕见', weight: 25, color: '#4ade80' },
    rare:      { name: '稀有', weight: 5,  color: '#f87171' },
    legendary: { name: '传说', weight: 0.35, color: '#fbbf24' },
  };

  /* ------------------------------ 塔罗牌 ------------------------------ */
  const TAROTS = {};
  function tarot(id, name, emoji, needs, hooks) {
    TAROTS[id] = Object.assign({ id, kind: 'tarot', name, emoji, needs, cost: 3 }, hooks);
  }
  function enhanceTarot(id, name, emoji, n, enh) {
    tarot(id, name, emoji, { min: 1, max: n }, {
      use(c, cards) { cards.forEach((card) => c.enhance(card, enh)); },
      desc: () => `将最多 ${n} 张选中的牌\n强化为${ENHANCEMENTS[enh].name}`,
    });
  }
  function suitTarot(id, name, emoji, suit) {
    tarot(id, name, emoji, { min: 1, max: 3 }, {
      use(c, cards) { cards.forEach((card) => c.setSuit(card, suit)); },
      desc: () => `将最多 3 张选中的牌\n变为 ${SUIT_INFO[suit].sym} ${SUIT_INFO[suit].name}`,
    });
  }

  tarot('t_fool', '愚者', '🃏', null, {
    canUse(c) {
      const l = c.state.lastUsed;
      return !!(l && (l.kind === 'tarot' || l.kind === 'planet'));
    },
    use(c) { c.addConsumable(c.state.lastUsed.kind, c.state.lastUsed.id); },
    desc: (state) => {
      const l = state && state.lastUsed;
      const nm = l ? (l.kind === 'tarot' ? TAROTS[l.id].name : PLANETS[l.id].name) : '（尚未使用过）';
      return `复制上一次使用的消耗牌\n${nm}`;
    },
  });
  enhanceTarot('t_magician', '魔术师', '🎩', 2, 'lucky');
  enhanceTarot('t_empress', '女皇', '👸', 2, 'mult');
  enhanceTarot('t_hierophant', '教皇', '⛪', 2, 'bonus');
  enhanceTarot('t_lovers', '恋人', '💘', 1, 'wild');
  enhanceTarot('t_chariot', '战车', '🏎️', 1, 'steel');
  enhanceTarot('t_justice', '正义', '⚖️', 1, 'glass');
  enhanceTarot('t_devil', '恶魔', '😈', 1, 'gold');
  enhanceTarot('t_tower', '高塔', '🗼', 1, 'stone');
  tarot('t_hanged_man', '倒吊人', '🪢', { min: 1, max: 2 }, {
    use(c, cards) { cards.forEach((card) => c.destroyCard(card)); },
    desc: () => `摧毁最多 2 张选中的牌`,
  });
  tarot('t_death', '死神', '💀', { min: 2, max: 2 }, {
    use(c, cards) {
      // 最左边的牌变成最右边的牌
      c.cloneInto(cards[0], cards[1]);
    },
    desc: () => `将最左边的牌\n变成最右边的牌`,
  });
  tarot('t_temperance', '节制', '🏺', null, {
    use(c) {
      const total = c.state.jokers.reduce((s, j) => s + sellValue(j), 0);
      c.money(Math.min(50, total));
    },
    desc: (state) => {
      const total = state ? state.jokers.reduce((s, j) => s + sellValue(j), 0) : 0;
      return `获得所有小丑牌售价的总和\n（当前 $${Math.min(50, total)}，上限 $50）`;
    },
  });
  tarot('t_hermit', '隐士', '🏮', null, {
    use(c) { c.money(Math.min(20, c.state.money)); },
    desc: () => `金钱翻倍（最多 +$20）`,
  });
  tarot('t_wheel', '命运之轮', '🎡', null, {
    use(c) {
      const pool = c.state.jokers.filter((j) => !j.edition);
      if (pool.length && c.chance(1, 4)) {
        const j = c.pick(pool);
        c.edition(j, c.pick(['foil', 'holo', 'poly']));
      } else {
        c.fail('没有中…');
      }
    },
    desc: () => `1/4 概率给随机一个小丑牌\n加上 闪箔 / 全息 / 多彩`,
  });
  tarot('t_strength', '力量', '🦁', { min: 1, max: 2 }, {
    use(c, cards) { cards.forEach((card) => c.rankUp(card)); },
    desc: () => `将最多 2 张选中的牌\n点数 +1（A 变为 2）`,
  });
  suitTarot('t_star', '星星', '⭐', 'S');
  suitTarot('t_moon', '月亮', '🌙', 'H');
  suitTarot('t_sun', '太阳', '☀️', 'C');
  suitTarot('t_world', '世界', '🌍', 'D');
  tarot('t_judgement', '审判', '📯', null, {
    canUse(c) { return c.state.jokers.length < c.state.mods.jokerSlots; },
    use(c) { c.addJoker(c.rollJoker()); },
    desc: () => `随机获得一个小丑牌\n（需要有空位）`,
  });

  function sellValue(j) {
    const d = JOKERS[j.id];
    if (d.sellValue) return d.sellValue(j);
    return Math.max(1, Math.floor(j.cost / 2));
  }

  /* ------------------------------ 星球牌 ------------------------------ */
  const PLANETS = {};
  function planet(id, name, emoji, hands) {
    PLANETS[id] = {
      id, kind: 'planet', name, emoji, hands, cost: 3,
      desc: (state) => {
        const h = hands[0];
        const lv = state ? state.levels[h] || 1 : 1;
        return `升级「${HANDS[h].name}」\n当前等级 Lv.${lv}`;
      },
    };
  }
  planet('c_pluto', '冥王星', '🥶', ['high_card']);
  planet('c_mercury', '水星', '🪨', ['pair']);
  planet('c_uranus', '天王星', '🌀', ['two_pair']);
  planet('c_venus', '金星', '✨', ['three_kind']);
  planet('c_saturn', '土星', '🪐', ['straight']);
  planet('c_jupiter', '木星', '🟠', ['flush']);
  planet('c_earth', '地球', '🌍', ['full_house']);
  planet('c_mars', '火星', '🔴', ['four_kind']);
  planet('c_neptune', '海王星', '🔵', ['straight_flush', 'royal_flush']);
  planet('c_planetx', '行星 X', '✖️', ['five_kind']);
  planet('c_ceres', '谷神星', '🌾', ['flush_house']);
  planet('c_eris', '阋神星', '🌑', ['flush_five']);

  /* ------------------------------ 优惠券 ------------------------------ */
  const VOUCHERS = {};
  function voucher(id, name, emoji, desc, apply) {
    VOUCHERS[id] = { id, kind: 'voucher', name, emoji, desc: () => desc, apply, cost: 10 };
  }
  voucher('v_overstock', '超量库存', '📦', '商店多 1 个小丑栏位', (m) => { m.shopJokers += 1; });
  voucher('v_clearance', '清仓大甩卖', '🏷️', '商店所有商品 75 折', (m) => { m.discount = 0.25; });
  voucher('v_reroll_surplus', '骰子盈余', '🎲', '重掷费用 -$2', (m) => { m.rerollDiscount += 2; });
  voucher('v_grabber', '抓手', '🧤', '每回合 +1 次出牌', (m) => { m.hands += 1; });
  voucher('v_wasteful', '浪费', '🗑️', '每回合 +1 次弃牌', (m) => { m.discards += 1; });
  voucher('v_seed_money', '种子资金', '🌱', '利息上限提高到 $10', (m) => { m.interestCap = Math.max(m.interestCap, 10); });
  voucher('v_money_tree', '摇钱树', '🌳', '利息上限提高到 $20', (m) => { m.interestCap = Math.max(m.interestCap, 20); });
  voucher('v_paint_brush', '画笔', '🖌️', '手牌上限 +1', (m) => { m.handSize += 1; });
  voucher('v_antimatter', '反物质', '⚛️', '小丑牌栏位 +1', (m) => { m.jokerSlots += 1; });
  voucher('v_crystal_ball', '水晶球', '🔮', '消耗牌栏位 +1', (m) => { m.consumableSlots += 1; });
  voucher('v_telescope', '望远镜', '🔭', '商店总会额外出现 1 张星球牌', (m) => { m.telescope = true; });

  /* ------------------------------ Boss 盲注 ------------------------------ */
  const BOSSES = {};
  function boss(id, name, emoji, desc, o) {
    BOSSES[id] = Object.assign({
      id, name, emoji, desc,
      targetMult: 2, handsDelta: 0, discardsDelta: 0, handSizeDelta: 0,
      palette: ['#2a0812', '#b3122f', '#ff5d73'],
    }, o || {});
  }
  boss('b_hook', '钩子', '🪝', '每次出牌后\n随机弃掉 2 张手牌', { palette: ['#1f0a2e', '#7a1fa2', '#ff7ab8'] });
  boss('b_wall', '墙', '🧱', '超大盲注\n目标得分 ×4', { targetMult: 4, palette: ['#231c0c', '#a8620a', '#ffd166'] });
  boss('b_needle', '针', '📍', '只能出 1 手牌', { targetMult: 1, handsDelta: -3, palette: ['#0d1b2a', '#1d6fa5', '#8be9fd'] });
  boss('b_manacle', '镣铐', '⛓️', '手牌上限 -1', { handSizeDelta: -1, palette: ['#161616', '#555b6e', '#c9c9c9'] });
  boss('b_water', '水', '💧', '没有弃牌次数', { discardsDelta: -99, palette: ['#041c2c', '#0a6c8f', '#5eead4'] });
  boss('b_flint', '燧石', '🪨', '牌型的基础筹码和倍率减半', { palette: ['#1c1208', '#8a4b1f', '#ff9f43'] });
  boss('b_eye', '眼', '👁️', '本回合每种牌型\n只能打出一次', { palette: ['#140a2a', '#5b21b6', '#c4b5fd'] });
  boss('b_mouth', '口', '👄', '只能打出一种牌型', { palette: ['#2a0a1e', '#a3154a', '#ff8fab'] });
  boss('b_psychic', '通灵', '🔮', '必须一次打出 5 张牌', { palette: ['#0b1d2e', '#3b3fa8', '#a5b4fc'] });
  boss('b_plant', '植物', '🌿', '所有人头牌无效', { debuff: (card) => isFace(card), palette: ['#06200f', '#15803d', '#86efac'] });
  boss('b_club', '梅花', '♣', '所有 ♣ 无效', { debuff: (card) => card.suit === 'C', palette: ['#0c1a14', '#1f6f54', '#6ee7b7'] });
  boss('b_heart', '红桃', '♥', '所有 ♥ 无效', { debuff: (card) => card.suit === 'H', palette: ['#2b0710', '#b81d3a', '#fda4af'] });
  boss('b_spade', '黑桃', '♠', '所有 ♠ 无效', { debuff: (card) => card.suit === 'S', palette: ['#0c1220', '#33456b', '#93c5fd'] });
  boss('b_diamond', '方块', '♦', '所有 ♦ 无效', { debuff: (card) => card.suit === 'D', palette: ['#2a1206', '#b45309', '#fcd34d'] });
  boss('b_arm', '手臂', '💪', '打出的牌型等级永久 -1', { palette: ['#240b0b', '#991b1b', '#fca5a5'] });
  boss('b_wheel', '轮子', '🎡', '1/7 的牌反面朝上', { palette: ['#1a1030', '#6d28d9', '#ddd6fe'] });
  boss('b_tooth', '牙齿', '🦷', '每打出一张牌 -$1', { palette: ['#1f1309', '#9a3412', '#fdba74'] });
  boss('b_pillar', '支柱', '🏛️', '弃牌次数 -1', { discardsDelta: -1, palette: ['#1b1b12', '#716b3a', '#e9e3a6'] });

  /* ------------------------------ 盲注 ------------------------------ */
  const BLINDS = [
    { id: 'small', name: '小盲注', desc: '没有特殊效果', mult: 1, reward: 3, palette: ['#06202a', '#0f6f86', '#5eead4'] },
    { id: 'big', name: '大盲注', desc: '没有特殊效果', mult: 1.5, reward: 4, palette: ['#2a1506', '#b45309', '#fbbf24'] },
    { id: 'boss', name: 'Boss 盲注', desc: '', mult: 2, reward: 5, palette: ['#2a0812', '#b3122f', '#ff5d73'] },
  ];

  /* ------------------------------ 牌组 ------------------------------ */
  const DECKS = {};
  function deck(id, name, emoji, desc, o) {
    DECKS[id] = Object.assign({ id, name, emoji, desc }, o || {});
  }
  deck('d_red', '红色牌组', '🔴', '每回合 +1 次弃牌', { discards: 1, color: '#ef4444' });
  deck('d_blue', '蓝色牌组', '🔵', '每回合 +1 次出牌', { hands: 1, color: '#3b82f6' });
  deck('d_yellow', '黄色牌组', '🟡', '开局额外 +$10', { money: 10, color: '#eab308' });
  deck('d_magic', '魔法牌组', '🟣', '开局自带 2 张塔罗牌和 1 张星球牌，消耗牌栏位 +1', { consumables: ['tarot', 'tarot', 'planet'], mods: { consumableSlots: 3 }, color: '#a855f7' });
  deck('d_abandoned', '弃徒牌组', '⚫', '牌组中没有 J、Q、K（共 40 张）', { noFaces: true, color: '#6b7280' });
  deck('d_checkered', '棋盘牌组', '🏁', '只有 26 张 ♠ 和 26 张 ♥', { suits: ['S', 'H'], color: '#f43f5e' });

  /* ------------------------------ 标签（跳过盲注的奖励） ------------------------------ */
  const TAGS = {};
  function tag(id, name, emoji, desc) { TAGS[id] = { id, name, emoji, desc }; }
  tag('tag_investment', '投资标签', '💰', '立即获得 $10');
  tag('tag_charm', '魅力标签', '🌟', '下一个商店全场 50% 折扣');
  tag('tag_meteor', '流星标签', '☄️', '随机升级 3 种牌型');
  tag('tag_handy', '巧手标签', '🖐️', '下一回合 +2 次出牌');
  tag('tag_garbage', '垃圾标签', '🗑️', '下一回合 +2 次弃牌');
  tag('tag_reroll', '重掷标签', '🎲', '下一个商店重掷免费');
  tag('tag_orbital', '轨道标签', '🪐', '下一回合所有牌型等级 +2');

  /* ------------------------------ 导出 ------------------------------ */
  B.data = {
    SUITS, SUIT_INFO, RANK_NAMES, rankName, cardName, isFace, rankChips, hasSuit, suitSet,
    HAND_ORDER, HANDS, ENHANCEMENTS, EDITIONS,
    JOKERS, JOKER_LIST, RARITY_INFO, sellValue,
    TAROTS, PLANETS, VOUCHERS, BOSSES, BLINDS, DECKS, TAGS,
  };
})(typeof window !== 'undefined' ? window : globalThis);
