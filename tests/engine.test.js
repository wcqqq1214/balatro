/* 引擎单元测试：node tests/engine.test.js */
'use strict';
const assert = require('assert');
const path = require('path');
require(path.join(__dirname, '..', 'js', 'data.js'));
require(path.join(__dirname, '..', 'js', 'engine.js'));
const B = globalThis.B;
const D = B.data;
const E = B.engine;

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (err) {
    console.error('  ✗ ' + name);
    console.error(err);
    process.exitCode = 1;
  }
}
function parseSpec(s) {
  if (s === 'stone') return { enhancement: 'stone' };
  const m = /^(\d+|[JQKA])([SHDC])(.*)$/.exec(s);
  const rank = { J: 11, Q: 12, K: 13, A: 14 }[m[1]] || +m[1];
  return { suit: m[2], rank, enhancement: m[3] || null };
}
/** 仅用于牌型判定的假牌 */
function cards(spec) {
  return spec.map((s, i) => Object.assign({
    uid: 9000 + i, suit: 'S', rank: 2, enhancement: null, edition: null, bonusChips: 0,
  }, parseSpec(s)));
}
function fresh(opts) {
  return E.newRun(Object.assign({ seed: 'TESTSEED', deck: 'd_red' }, opts || {}));
}
/** 把真实牌组里的牌按规格发成手牌（测试专用） */
function deal(st, handSpec) {
  const used = new Set();
  st.hand = handSpec.map((s) => {
    const p = parseSpec(s);
    const card = st.deck.find((c) => !used.has(c.uid)
      && (!p.rank || (c.suit === p.suit && c.rank === p.rank)));
    used.add(card.uid);
    card.enhancement = p.enhancement;
    return card;
  });
  st.drawPile = st.deck.filter((c) => !used.has(c.uid));
  return st;
}
function setup(handSpec, opts) {
  const st = fresh(opts);
  E.startBlind(st);
  return deal(st, handSpec);
}
function addJoker(st, id, state) {
  const j = { uid: 500 + st.jokers.length, id, edition: null, state: state || D.JOKERS[id].state(), cost: D.JOKERS[id].cost };
  st.jokers.push(j);
  return j;
}
function play(st, spec) {
  const ids = st.hand.filter((c) => spec.includes(D.rankName(c.rank) + c.suit)).map((c) => c.uid);
  return E.playHand(st, ids);
}
function playRanks(st, ranks, n) {
  const ids = st.hand.filter((c) => ranks.includes(c.rank)).slice(0, n || ranks.length).map((c) => c.uid);
  return E.playHand(st, ids);
}

console.log('牌型判定');
test('高牌 / 对子 / 两对 / 三条', () => {
  assert.strictEqual(E.evaluate(cards(['AS', '9H', '7D', '5C', '2S'])).type, 'high_card');
  assert.strictEqual(E.evaluate(cards(['KS', 'KH', '9D', '5C', '2S'])).type, 'pair');
  assert.strictEqual(E.evaluate(cards(['KS', 'KH', '9D', '9C', '2S'])).type, 'two_pair');
  assert.strictEqual(E.evaluate(cards(['KS', 'KH', 'KD', '9C', '2S'])).type, 'three_kind');
});
test('顺子 / 轮子顺 / 同花 / 葫芦 / 四条', () => {
  assert.strictEqual(E.evaluate(cards(['10S', '9H', '8D', '7C', '6S'])).type, 'straight');
  assert.strictEqual(E.evaluate(cards(['AS', '2H', '3D', '4C', '5S'])).type, 'straight');
  assert.strictEqual(E.evaluate(cards(['AS', 'KH', 'QD', 'JC', '10S'])).type, 'straight');
  assert.strictEqual(E.evaluate(cards(['AS', '2H', '3D', '4C', '6S'])).type, 'high_card');
  assert.strictEqual(E.evaluate(cards(['AH', 'JH', '9H', '5H', '2H'])).type, 'flush');
  assert.strictEqual(E.evaluate(cards(['KS', 'KH', 'KD', '9C', '9S'])).type, 'full_house');
  assert.strictEqual(E.evaluate(cards(['KS', 'KH', 'KD', 'KC', '9S'])).type, 'four_kind');
  assert.strictEqual(E.evaluate(cards(['KS', 'KH', 'KD', 'KC'])).type, 'four_kind');
});
test('同花顺 / 皇家同花顺 / 五条 / 同花葫芦 / 同花五条', () => {
  assert.strictEqual(E.evaluate(cards(['10S', '9S', '8S', '7S', '6S'])).type, 'straight_flush');
  assert.strictEqual(E.evaluate(cards(['AS', 'KS', 'QS', 'JS', '10S'])).type, 'royal_flush');
  assert.strictEqual(E.evaluate(cards(['KS', 'KH', 'KD', 'KC', 'KS'])).type, 'five_kind');
  assert.strictEqual(E.evaluate(cards(['KH', 'KH', 'KH', 'KH', 'KH'])).type, 'flush_five');
  assert.strictEqual(E.evaluate(cards(['KH', 'KH', 'KH', '9H', '9H'])).type, 'flush_house');
});
test('contains 标记', () => {
  const ev = E.evaluate(cards(['KS', 'KH', 'KD', '9C', '9S']));
  assert.ok(ev.contains.full_house && ev.contains.three_kind && ev.contains.two_pair && ev.contains.pair);
  assert.ok(!ev.contains.flush && !ev.contains.straight && !ev.contains.four_kind);
  const f = E.evaluate(cards(['AH', 'AH', 'JH', '9H', '2H']));
  assert.strictEqual(f.type, 'flush');
  assert.ok(f.contains.pair);
});
test('计分牌：只有组成牌型的牌计分', () => {
  const p = E.evaluate(cards(['KS', 'KH', '9D', '5C', '2S']));
  assert.deepStrictEqual(p.scoring.map((c) => c.rank), [13, 13]);
  const h = E.evaluate(cards(['9S', '7H', '5D', '3C', '2S']));
  assert.deepStrictEqual(h.scoring.map((c) => c.rank), [9]);
  const t = E.evaluate(cards(['KS', 'KH', '9D', '9C', '2S']));
  assert.strictEqual(t.scoring.length, 4);
});
test('石头牌：无点数花色但永远计分', () => {
  const ev = E.evaluate(cards(['KS', 'KH', '9D', 'stone', '2S']));
  assert.strictEqual(ev.type, 'pair');
  assert.strictEqual(ev.scoring.length, 3);
  assert.strictEqual(D.rankChips(cards(['stone'])[0]), 0);
  // 四张同花色 + 石头牌：不构成同花（需要 5 张有花色的牌）
  assert.strictEqual(E.evaluate(cards(['AH', 'JH', '9H', '5H', 'stone'])).type, 'high_card');
});
test('万能牌与模糊小丑', () => {
  assert.strictEqual(E.evaluate(cards(['AH', 'JH', '9H', '5H', '2Swild'])).type, 'flush');
  assert.strictEqual(E.evaluate(cards(['AH', 'JH', '9D', '5D', '2H']), { smeared: true }).type, 'flush');
  assert.strictEqual(E.evaluate(cards(['AS', 'JS', '9C', '5C', '2S']), { smeared: true }).type, 'flush');
});

console.log('计分');
test('基础分：对 7 = (10+14)×2 = 48', () => {
  const st = setup(['7S', '7H', '9D', '5C', '2S']);
  const r = play(st, ['7S', '7H']);
  assert.strictEqual(r.total, 48);
  assert.strictEqual(r.commit.roundScore, 48);
  assert.strictEqual(st.handsLeft, 3);
  assert.strictEqual(st.hand.length, 8);
});
test('高牌只算最大的一张', () => {
  const st = setup(['AS', '9H', '7D', '5C', '2S']);
  assert.strictEqual(play(st, ['AS', '9H', '7D']).total, (5 + 11) * 1);
});
test('小丑 +4 倍率', () => {
  const st = setup(['7S', '7H', '9D', '5C', '2S']);
  addJoker(st, 'j_joker');
  assert.strictEqual(play(st, ['7S', '7H']).total, 24 * 6);
});
test('花色小丑按张触发', () => {
  const st = setup(['7S', '7H', '7D', '5C', '2S']);
  addJoker(st, 'j_greedy');
  const r = play(st, ['7S', '7H', '7D']);
  assert.strictEqual(r.chips, 30 + 21);
  assert.strictEqual(r.mult, 3 + 3);
});
test('+倍率 在 ×倍率 之前（顺序敏感）', () => {
  const st = setup(['7S', '7H', '9D', '5C', '2S']);
  addJoker(st, 'j_cavendish');
  addJoker(st, 'j_joker');
  assert.strictEqual(play(st, ['7S', '7H']).total, 24 * (2 * 3 + 4));
  const st2 = setup(['7S', '7H', '9D', '5C', '2S']);
  addJoker(st2, 'j_joker');
  addJoker(st2, 'j_cavendish');
  assert.strictEqual(play(st2, ['7S', '7H']).total, 24 * ((2 + 4) * 3));
});
test('蓝图复制右侧小丑', () => {
  const st = setup(['7S', '7H', '9D', '5C', '2S']);
  addJoker(st, 'j_blueprint');
  addJoker(st, 'j_joker');
  assert.strictEqual(play(st, ['7S', '7H']).total, 24 * (2 + 4 + 4));
});
test('蓝图链式复制 / 最右蓝图无效', () => {
  const st = setup(['7S', '7H', '9D', '5C', '2S']);
  addJoker(st, 'j_blueprint');
  addJoker(st, 'j_blueprint');
  addJoker(st, 'j_joker');
  assert.strictEqual(play(st, ['7S', '7H']).total, 24 * (2 + 4 + 4 + 4));
  const st2 = setup(['7S', '7H', '9D', '5C', '2S']);
  addJoker(st2, 'j_joker');
  addJoker(st2, 'j_blueprint');
  assert.strictEqual(play(st2, ['7S', '7H']).total, 24 * 6);
});
test('头脑风暴复制最左侧', () => {
  const st = setup(['7S', '7H', '9D', '5C', '2S']);
  addJoker(st, 'j_joker');
  addJoker(st, 'j_brainstorm');
  assert.strictEqual(play(st, ['7S', '7H']).total, 24 * (2 + 4 + 4));
  const st2 = setup(['7S', '7H', '9D', '5C', '2S']);
  addJoker(st2, 'j_brainstorm');
  addJoker(st2, 'j_joker');
  assert.strictEqual(play(st2, ['7S', '7H']).total, 24 * 6);
});
test('重触发：袜子与布鞋', () => {
  const st = setup(['KS', 'KH', '9D', '5C', '2S']);
  addJoker(st, 'j_sock_buskin');
  const r = play(st, ['KS', 'KH']);
  assert.strictEqual(r.chips, 10 + 20 + 20);
  assert.strictEqual(r.steps.filter((s) => s.t === 'retrigger').length, 2);
});
test('手牌中的钢铁牌 ×1.5，默剧重触发', () => {
  const st = setup(['7S', '7H', '9D', '5C', '2S']);
  st.hand[2].enhancement = 'steel';
  addJoker(st, 'j_mime');
  const r = play(st, ['7S', '7H']);
  assert.strictEqual(r.mult, 2 * 1.5 * 1.5);
});
test('男爵：手牌中的 K ×1.5', () => {
  const st = setup(['7S', '7H', 'KD', '5C', '2S']);
  addJoker(st, 'j_baron');
  assert.strictEqual(play(st, ['7S', '7H']).mult, 3);
});
test('水花：所有打出的牌都计分', () => {
  const st = setup(['7S', '7H', '9D', '5C', '2S']);
  addJoker(st, 'j_splash');
  assert.strictEqual(play(st, ['7S', '7H', '9D', '5C', '2S']).chips, 10 + 7 + 7 + 9 + 5 + 2);
});
test('强化牌与版本', () => {
  const st = setup(['7S', '7H', '9D', '5C', '2S']);
  st.hand[0].enhancement = 'bonus';
  st.hand[1].enhancement = 'mult';
  st.hand[0].edition = 'poly';
  // 按从左到右的顺序结算：左牌先 ×1.5，再 +4
  const r = play(st, ['7S', '7H']);
  assert.strictEqual(r.chips, 10 + 7 + 30 + 7);
  assert.strictEqual(r.mult, 2 * 1.5 + 4);
});
test('牌型等级', () => {
  const st = setup(['7S', '7H', '9D', '5C', '2S']);
  st.levels.pair = 3;
  assert.strictEqual(play(st, ['7S', '7H']).total, (10 + 30 + 14) * 4);
});
test('超新星 / 老千', () => {
  const st = setup(['7S', '7H', '7D', '7C', '2S', '3S', '4H', '5D']);
  addJoker(st, 'j_supernova');
  addJoker(st, 'j_card_sharp');
  const a = playRanks(st, [7], 2);
  assert.strictEqual(a.mult, 2 + 1);
  const b = playRanks(st, [7], 2);
  assert.strictEqual(b.mult, (2 + 2) * 3);
});
test('爆米花每手 -4', () => {
  const st = setup(['7S', '7H', '7D', '7C', '2S', '3S', '4H', '5D']);
  addJoker(st, 'j_popcorn');
  assert.strictEqual(playRanks(st, [7], 2).mult, 22);
  assert.strictEqual(playRanks(st, [7], 2).mult, 18);
});
test('玻璃牌破碎会移出牌组', () => {
  let shattered = 0;
  for (let i = 0; i < 60; i++) {
    const st = setup(['7S', '7H', '9D', '5C', '2S'], { seed: 'GLASS' + i });
    st.hand[0].enhancement = 'glass';
    const r = play(st, ['7S', '7H']);
    assert.strictEqual(r.mult, 4);
    if (r.shattered.length) {
      shattered++;
      assert.ok(!st.deck.some((c) => c.uid === r.shattered[0]));
    }
  }
  assert.ok(shattered > 5 && shattered < 45, '破碎概率应接近 1/4，实际 ' + shattered + '/60');
});

console.log('弃牌');
test('弃牌次数与补牌', () => {
  const st = setup(['7S', '7H', '9D', '5C', '2S']);
  const r = E.discard(st, st.hand.slice(0, 3).map((c) => c.uid));
  assert.ok(r.ok);
  assert.strictEqual(st.discardsLeft, 3); // 红色牌组 3+1
  assert.strictEqual(st.hand.length, 8);
  assert.strictEqual(E.discard(st, []).ok, false);
});
test('无面小丑 +$5', () => {
  const st = setup(['KS', 'KH', 'QD', '5C', '2S']);
  addJoker(st, 'j_faceless');
  const r = E.discard(st, st.hand.slice(0, 3).map((c) => c.uid));
  assert.strictEqual(r.money, 5);
  assert.strictEqual(st.money, 9);
});
test('约里克每弃 2 张 +1', () => {
  const st = setup(['KS', 'KH', 'QD', '5C', '2S', '3S', '4H', '5D']);
  const j = addJoker(st, 'j_yorick');
  E.discard(st, st.hand.slice(0, 2).map((c) => c.uid));
  assert.strictEqual(j.state.xmult, 2);
});

console.log('Boss 盲注');
function withBoss(id, handSpec) {
  const st = fresh();
  st.ante = 1; st.blindIndex = 2; st.bosses[0] = id;
  E.startBlind(st);
  return deal(st, handSpec);
}
test('墙：目标 ×4', () => {
  const st = withBoss('b_wall', ['7S', '7H', '9D', '5C', '2S']);
  assert.strictEqual(st.target, 1200);
});
test('针：只有 1 手牌', () => {
  const st = withBoss('b_needle', ['7S', '7H', '9D', '5C', '2S']);
  assert.strictEqual(st.handsLeft, 1);
  assert.strictEqual(st.target, 300);
});
test('水：没有弃牌', () => {
  const st = withBoss('b_water', ['7S', '7H', '9D', '5C', '2S']);
  assert.strictEqual(st.discardsLeft, 0);
});
test('燧石：基础筹码与倍率减半', () => {
  const st = withBoss('b_flint', ['7S', '7H', '9D', '5C', '2S']);
  const r = play(st, ['7S', '7H']);
  assert.strictEqual(r.chips, 5 + 14);
  assert.strictEqual(r.mult, 1);
});
test('植物：人头牌无效', () => {
  const st = withBoss('b_plant', ['KS', 'KH', '9D', '5C', '2S']);
  const r = play(st, ['KS', 'KH']);
  assert.strictEqual(r.total, 10 * 2);
});
test('眼：同种牌型第二次无效', () => {
  const st = withBoss('b_eye', ['7S', '7H', '7D', '7C', '2S', '3S', '4H', '5D']);
  assert.strictEqual(playRanks(st, [7], 2).total, 48);
  assert.strictEqual(playRanks(st, [7], 2).total, 20);
});
test('口：只能打一种牌型', () => {
  const st = withBoss('b_mouth', ['7S', '7H', '9D', '9C', '2S', '3S', '4H', '5D']);
  play(st, ['7S', '7H']);
  // 单张 = 高牌：可以打出，但整手牌无效，只剩基础分 5 × 1
  const r = playRanks(st, [9], 1);
  assert.ok(r.ok);
  assert.strictEqual(r.total, 5);
  assert.ok(E.preview(st, st.hand.map((c) => c.uid)).debuffed);
  assert.ok(playRanks(st, [9], 2).ok);
});
test('通灵：必须 5 张', () => {
  const st = withBoss('b_psychic', ['7S', '7H', '9D', '9C', '2S', '3S', '4H', '5D']);
  assert.strictEqual(E.playHand(st, st.hand.slice(0, 4).map((c) => c.uid)).ok, false);
  assert.ok(E.playHand(st, st.hand.slice(0, 5).map((c) => c.uid)).ok);
});
test('牙齿：每张牌 -$1', () => {
  const st = withBoss('b_tooth', ['7S', '7H', '9D', '5C', '2S']);
  play(st, ['7S', '7H']);
  assert.strictEqual(st.money, 2);
});
test('手臂：牌型等级 -1', () => {
  const st = withBoss('b_arm', ['7S', '7H', '9D', '5C', '2S']);
  st.levels.pair = 2;
  const r = play(st, ['7S', '7H']);
  assert.strictEqual(r.total, (10 + 15 + 14) * 3);
  assert.strictEqual(st.levels.pair, 1);
});
test('钩子：出牌后弃 2 张', () => {
  const st = withBoss('b_hook', ['7S', '7H', '9D', '5C', '2S', '3S', '4H', '5D']);
  const r = play(st, ['7S', '7H']);
  assert.strictEqual(r.commit.hooked.length, 2);
  assert.strictEqual(st.hand.length, 8);
});
test('希科：Boss 无效', () => {
  const st = withBoss('b_water', ['7S', '7H', '9D', '5C', '2S']);
  addJoker(st, 'j_chicot');
  st.discardsLeft = 0;
  E.startBlind(st);
  assert.strictEqual(st.bossActive, null);
  assert.strictEqual(st.discardsLeft, 4);
});

console.log('流程 / 商店');
test('盲注目标', () => {
  const st = fresh();
  assert.strictEqual(E.blindInfo(st, 0).target, 300);
  assert.strictEqual(E.blindInfo(st, 1).target, 450);
  assert.strictEqual(E.blindInfo(st, 2).target, 600);
  st.ante = 8;
  assert.strictEqual(E.blindInfo(st, 0).target, 50000);
  assert.strictEqual(E.blindInfo(st, 1).target, 75000);
});
test('结算：盲注奖励 + 剩余出牌 + 利息', () => {
  const st = setup(['7S', '7H', '9D', '5C', '2S']);
  st.roundScore = st.target;
  st.money = 12;
  const r = E.cashOut(st);
  assert.strictEqual(r.items[0].n, 3);
  assert.strictEqual(r.items[1].n, 4);
  assert.strictEqual(r.items[2].n, 2);
  assert.strictEqual(st.money, 12 + 9);
  assert.strictEqual(st.phase, 'shop');
  assert.ok(st.shop.jokers.length >= 2);
  assert.strictEqual(st.shop.consumables.length, 2);
});
test('购买 / 出售 / 重掷', () => {
  const st = fresh();
  E.startBlind(st);
  st.roundScore = st.target;
  E.cashOut(st);
  st.money = 100;
  const j = st.shop.jokers[0];
  const r = E.buy(st, 'joker', 0);
  assert.ok(r.ok);
  assert.strictEqual(st.jokers.length, 1);
  assert.strictEqual(st.money, 100 - j.cost);
  const s = E.sellJoker(st, 0);
  assert.ok(s.ok && s.value >= 1);
  const cost = E.rerollCost(st);
  assert.strictEqual(cost, 5);
  assert.ok(E.reroll(st).ok);
  assert.strictEqual(E.rerollCost(st), 6);
});
test('栏位已满 / 金钱不足', () => {
  const st = fresh();
  E.startBlind(st);
  st.roundScore = st.target;
  E.cashOut(st);
  st.money = 1;
  assert.strictEqual(E.buy(st, 'joker', 0).ok, false);
  st.money = 100;
  for (let i = 0; i < 5; i++) addJoker(st, 'j_joker');
  assert.strictEqual(E.buy(st, 'joker', 0).ok, false);
});
test('优惠券', () => {
  const st = fresh();
  E.startBlind(st);
  st.roundScore = st.target; st.money = 100;
  E.cashOut(st);
  const id = st.shop.voucher.id;
  assert.ok(E.buy(st, 'voucher').ok);
  assert.ok(st.vouchers.includes(id));
  assert.strictEqual(st.shop.voucher, null);
  assert.strictEqual(E.buy(st, 'voucher').ok, false);
});
test('塔罗牌：强化 / 摧毁 / 复制', () => {
  const st = setup(['7S', '7H', '9D', '5C', '2S']);
  st.consumables.push({ uid: 1, kind: 'tarot', id: 't_magician' });
  let r = E.useConsumable(st, 0, [st.hand[0].uid, st.hand[1].uid]);
  assert.ok(r.ok);
  assert.strictEqual(st.hand[0].enhancement, 'lucky');
  assert.strictEqual(st.hand[1].enhancement, 'lucky');
  st.consumables.push({ uid: 2, kind: 'tarot', id: 't_hanged_man' });
  const n = st.deck.length;
  r = E.useConsumable(st, 0, [st.hand[0].uid]);
  assert.ok(r.ok);
  assert.strictEqual(st.deck.length, n - 1);
  // 愚者：消耗牌满栏时也能用（愚者本身腾出位置）
  st.consumables = [{ uid: 3, kind: 'tarot', id: 't_fool' }, { uid: 4, kind: 'planet', id: 'c_pluto' }];
  r = E.useConsumable(st, 0);
  assert.ok(r.ok);
  assert.strictEqual(st.consumables.length, 2);
  assert.strictEqual(st.consumables[1].id, 't_hanged_man');
});
test('星球牌升级', () => {
  const st = setup(['7S', '7H', '9D', '5C', '2S']);
  st.consumables.push({ uid: 1, kind: 'planet', id: 'c_mercury' });
  assert.ok(E.useConsumable(st, 0).ok);
  assert.strictEqual(st.levels.pair, 2);
});
test('死神：左牌变右牌', () => {
  const st = setup(['7S', '7H', '9D', '5C', '2S']);
  st.consumables.push({ uid: 1, kind: 'tarot', id: 't_death' });
  const ids = st.hand.slice(0, 2).map((c) => c.uid);
  assert.ok(E.useConsumable(st, 0, ids).ok);
  assert.strictEqual(st.hand[0].rank, 7);
  assert.strictEqual(st.hand[0].suit, 'H');
});
test('跳过盲注获得标签', () => {
  const st = fresh();
  const r = E.skipBlind(st);
  assert.ok(r.ok);
  assert.strictEqual(st.blindIndex, 1);
  assert.ok(D.TAGS[r.tag.id]);
  assert.strictEqual(E.skipBlind(st).ok, true);
  assert.strictEqual(E.skipBlind(st).ok, false);
});
test('存档往返', () => {
  const st = setup(['7S', '7H', '9D', '5C', '2S']);
  addJoker(st, 'j_popcorn');
  const copy = E.load(E.save(st));
  assert.deepStrictEqual(copy, JSON.parse(JSON.stringify(st)));
  const a = play(st, ['7S', '7H']);
  const b = play(copy, ['7S', '7H']);
  assert.strictEqual(a.total, b.total);
});

console.log('自动游玩（随机策略，验证不变量）');
test('模拟 40 局完整流程不抛异常', () => {
  for (let n = 0; n < 40; n++) {
    const st = E.newRun({ seed: 'BOT' + n, deck: ['d_red', 'd_blue', 'd_yellow', 'd_magic', 'd_abandoned', 'd_checkered'][n % 6] });
    let guard = 0;
    while (st.phase !== 'won' && st.phase !== 'lost' && guard++ < 400) {
      if (st.phase === 'select') {
        if (st.blindIndex < 2 && E.rand(st) < 0.15) { E.skipBlind(st); continue; }
        E.startBlind(st);
      } else if (st.phase === 'blind') {
        // 偶尔用一张消耗牌
        if (st.consumables.length && E.rand(st) < 0.5) {
          const idx = Math.floor(E.rand(st) * st.consumables.length);
          const ids = st.hand.slice(0, 3).map((c) => c.uid);
          E.useConsumable(st, idx, ids);
        }
        // 简单策略：先弃掉不成对的低牌，再打出最好的 5 张
        if (st.discardsLeft > 0 && E.rand(st) < 0.4) {
          E.sortHand(st, 'rank');
          const ids = st.hand.slice(-3).map((c) => c.uid);
          const r = E.discard(st, ids);
          assert.ok(r.ok);
        } else {
          E.sortHand(st, 'rank');
          const ids = st.hand.slice(0, Math.min(5, st.hand.length)).map((c) => c.uid);
          const r = E.playHand(st, ids);
          assert.ok(r.ok, r.msg);
          if (r.commit.lost) break;
          if (r.commit.won) {
            const c = E.cashOut(st);
            assert.ok(c.ok);
          }
        }
      } else if (st.phase === 'shop') {
        // 买得起就买
        for (let i = st.shop.jokers.length - 1; i >= 0; i--) {
          if (st.jokers.length < st.mods.jokerSlots && st.money >= st.shop.jokers[i].cost + 2) E.buy(st, 'joker', i);
        }
        for (let i = st.shop.consumables.length - 1; i >= 0; i--) {
          if (st.consumables.length < st.mods.consumableSlots && st.money >= st.shop.consumables[i].cost) E.buy(st, 'consumable', i);
        }
        if (st.shop.voucher && st.money >= st.shop.voucher.cost + 5) E.buy(st, 'voucher');
        if (E.rand(st) < 0.3) E.reroll(st);
        if (st.jokers.length > 3 && E.rand(st) < 0.2) E.sellJoker(st, 0);
        if (st.consumables.length && E.rand(st) < 0.5) {
          const idx = Math.floor(E.rand(st) * st.consumables.length);
          E.useConsumable(st, idx, []);
        }
        E.advance(st);
      }
      assert.ok(st.money >= 0, '金钱不应为负');
      assert.ok(st.jokers.length <= st.mods.jokerSlots);
      assert.ok(st.consumables.length <= st.mods.consumableSlots);
      assert.ok(st.hand.length <= st.handSize);
      const all = st.deck.length;
      assert.ok(all > 0 && all <= 52);
    }
    assert.ok(guard < 400, '流程应在有限步内结束');
  }
});

console.log('\n通过 ' + passed + ' 项测试' + (process.exitCode ? '，存在失败' : ''));
