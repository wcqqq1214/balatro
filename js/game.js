/* ==========================================================================
 *  流程：标题 → 选牌组 → 选盲注 → 出牌 / 弃牌 → 结算 → 商店 → … → 结局
 * ========================================================================== */
(function () {
  'use strict';
  const B = window.B, D = B.data, E = B.engine, UI = B.ui, FX = B.fx, BG = B.bg, A = B.audio;
  const { fmt, h, $, $$, esc, clamp } = UI;

  const Game = (B.game = {});
  const G = (Game.G = { st: null, sel: new Set(), busy: false, deck: 'd_red' });
  const SAVE_KEY = 'jokers-gambit.save', OPT_KEY = 'jokers-gambit.opt', BEST_KEY = 'jokers-gambit.best';
  const PAL = {
    title: ['#160a2e', '#6d28d9', '#ff6d00'],
    shop: ['#170f33', '#7c3aed', '#f59e0b'],
    win: ['#122a0c', '#4d7c0f', '#fde047'],
    lose: ['#1f0508', '#7f1d1d', '#ef4444'],
  };

  /* ------------------------------ 本地存储 ------------------------------ */
  function load(key, def) {
    try {
      const v = localStorage.getItem(key);
      return v ? Object.assign({}, def, JSON.parse(v)) : def;
    } catch (err) {
      return def;
    }
  }
  function store(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (err) { /* 无痕模式等 */ }
  }
  const opt = (Game.opt = load(OPT_KEY, { speed: 1, music: 0.5, sfx: 0.8, crt: true, shake: true, muted: false }));
  const best = (Game.best = load(BEST_KEY, { hand: 0, ante: 0, wins: 0, runs: 0 }));

  function applyOpt() {
    UI.speed = opt.speed;
    UI.shakeOn = opt.shake;
    A.setMusic(opt.music);
    A.setSfx(opt.sfx);
    A.setMuted(opt.muted);
    document.body.classList.toggle('no-crt', !opt.crt);
    store(OPT_KEY, opt);
  }

  Game.save = function () {
    const s = G.st;
    if (!s) return;
    if (s.phase !== 'select' && s.phase !== 'shop' && s.phase !== 'won') return;
    try { localStorage.setItem(SAVE_KEY, E.save(s)); } catch (err) { /* ignore */ }
  };
  function loadSave() {
    try {
      const j = localStorage.getItem(SAVE_KEY);
      return j ? E.load(j) : null;
    } catch (err) {
      return null;
    }
  }
  function clearSave() {
    try { localStorage.removeItem(SAVE_KEY); } catch (err) { /* ignore */ }
  }
  function noteBest(won) {
    const s = G.st;
    if (!s) return;
    best.ante = Math.max(best.ante || 0, s.ante);
    if (s.stats.bestHand && s.stats.bestHand.score > (best.hand || 0)) best.hand = s.stats.bestHand.score;
    if (won) best.wins = (best.wins || 0) + 1;
    store(BEST_KEY, best);
  }

  /* ------------------------------ 画面切换 ------------------------------ */
  function show(name) {
    $$('.screen').forEach((el) => el.classList.toggle('show', el.id === name));
  }
  function setGame(on) { $('#game').classList.toggle('hidden', !on); }
  function trim(n) {
    return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
  }
  function srcEl(s) {
    if (s.card != null) return UI.cardEls.get(s.card);
    if (s.joker != null) return UI.itemEls.get(s.joker);
    return null;
  }

  function buildScreens() {
    $('#overlay').innerHTML = `
      <div id="title" class="screen full">
        <div class="title-cards" id="title-cards"></div>
        <div class="title-wrap">
          <div class="logo">
            <div class="logo-cn" data-t="小丑牌">小丑牌</div>
            <div class="logo-en">JOKER'S GAMBIT</div>
            <div class="logo-tag">扑克肉鸽 · 用小丑牌打出天文数字</div>
          </div>
          <div class="menu">
            <button class="btn big primary" data-act="new">新的一局</button>
            <button class="btn big" data-act="continue" id="btn-continue">继续对局</button>
            <div class="menu-row">
              <button class="btn" data-act="help">玩法说明</button>
              <button class="btn" data-act="options">选项</button>
            </div>
          </div>
          <div class="best" id="best"></div>
        </div>
      </div>
      <div id="decksel" class="screen full">
        <div class="ds-wrap">
          <div class="ds-title">选择牌组</div>
          <div class="deck-grid" id="deck-grid"></div>
          <div class="ds-actions">
            <button class="btn" data-act="title">返回</button>
            <button class="btn big primary" data-act="start">开始对局</button>
          </div>
        </div>
      </div>
      <div id="end" class="screen full"></div>`;
    $('#center-overlay').innerHTML = `
      <div id="blindsel" class="screen"></div>
      <div id="shop" class="screen"></div>
      <div id="cashout" class="screen"></div>`;
    $('#deck-grid').innerHTML = Object.keys(D.DECKS).map((id) => {
      const d = D.DECKS[id];
      return `<div class="deck-card" data-act="pick-deck" data-deck="${id}" style="--dc:${d.color}">
        <div class="deck-emoji">${d.emoji}</div><div class="deck-name">${d.name}</div><div class="deck-desc">${d.desc}</div></div>`;
    }).join('');
    buildTitleCards();
  }

  function buildTitleCards() {
    const picks = [
      ['card', { suit: 'H', rank: 14, enhancement: null, edition: 'poly' }],
      ['joker', { id: 'j_joker', edition: 'holo' }],
      ['card', { suit: 'S', rank: 13, enhancement: 'steel', edition: null }],
      ['joker', { id: 'j_cavendish', edition: null }],
      ['card', { suit: 'D', rank: 12, enhancement: 'gold', edition: null }],
      ['joker', { id: 'j_triboulet', edition: 'poly' }],
      ['card', { suit: 'C', rank: 11, enhancement: 'glass', edition: null }],
      ['joker', { id: 'j_blueprint', edition: 'foil' }],
      ['card', { suit: 'H', rank: 10, enhancement: 'mult', edition: null }],
      ['card', { suit: 'S', rank: 14, enhancement: null, edition: 'holo' }],
    ];
    const spots = [
      [70, 110, -14], [250, 470, 9], [330, 90, 7], [1250, 120, 12], [1400, 470, -10],
      [1160, 600, -6], [120, 640, 11], [1420, 230, 16], [440, 664, -8], [1020, 70, 5],
    ];
    const wrap = $('#title-cards');
    wrap.innerHTML = picks.map((p, i) => {
      const face = p[0] === 'card'
        ? `<div class="pcard-face ${UI.faceClasses(p[1])}">${UI.cardFaceHTML(p[1])}</div>`
        : `<div class="pcard-face ${UI.jokerFaceClass(p[1])}">${UI.jokerFaceHTML(p[1])}</div>`;
      const s = spots[i];
      return `<div class="pcard deco ${p[0]}" style="left:${s[0]}px;top:${s[1]}px;--r:${s[2]}deg;--d:${(-i * 0.7).toFixed(1)}s">
        <div class="pcard-tilt"><div class="pcard-inner">${face}<div class="pcard-back"></div></div></div></div>`;
    }).join('');
  }

  /* ------------------------------ 标题 / 选牌组 ------------------------------ */
  function showTitle() {
    G.st = null;
    G.sel.clear();
    UI.clearCards();
    UI.clearItems();
    UI.hideScoreBox();
    UI.closeModal();
    setGame(false);
    show('title');
    BG.setPalette(PAL.title);
    A.music.setMood('title');
    const s = loadSave();
    $('#btn-continue').style.display = s ? '' : 'none';
    $('#best').innerHTML = best.runs
      ? `最高单手 <b>${fmt(best.hand)}</b> · 最远底注 <b>${best.ante}</b> · 通关 <b>${best.wins}</b> 次`
      : '第一次来？先看看「玩法说明」';
  }

  function showDeckSelect() {
    show('decksel');
    markDeck();
    A.sfx.click();
  }
  function markDeck() {
    $$('.deck-card').forEach((el) => el.classList.toggle('sel', el.dataset.deck === G.deck));
  }

  function startRun() {
    const s = E.newRun({ deck: G.deck });
    G.st = s;
    G.sel.clear();
    best.runs = (best.runs || 0) + 1;
    store(BEST_KEY, best);
    UI.clearCards();
    UI.clearItems();
    setGame(true);
    $('#game').classList.remove('dim');
    A.sfx.blind();
    enterBlindSelect();
  }

  function continueRun() {
    const s = loadSave();
    if (!s) { UI.toast('没有找到存档'); return; }
    G.st = s;
    G.sel.clear();
    UI.clearCards();
    UI.clearItems();
    setGame(true);
    $('#game').classList.remove('dim');
    A.sfx.blind();
    if (s.phase === 'shop') enterShop();
    else if (s.phase === 'won') showEnd(true);
    else enterBlindSelect();
  }

  /* ------------------------------ 盲注选择 ------------------------------ */
  function nextBlindInfo() {
    const s = G.st;
    // 商店里 blindIndex 仍是刚打完的那个盲注：下一个盲注是它的后一个；打完 Boss 才是下一底注的小盲注
    if (s.blindIndex < 2) return E.blindInfo(s, s.blindIndex + 1);
    return E.blindInfo(Object.assign({}, s, { ante: s.ante + 1 }), 0);
  }

  function enterBlindSelect() {
    const s = G.st;
    UI.clearCards();
    UI.hideScoreBox();
    UI.layoutTray();
    UI.renderVouchers();
    UI.renderHands();
    const info = E.blindInfo(s);
    UI.setBlind(info);
    UI.setScore(0, false);
    UI.syncMoney(false);
    UI.setLeft();
    BG.setPalette(info.palette);
    A.music.setMood(info.boss ? 'boss' : 'normal');
    renderBlindSelect();
    show('blindsel');
    updateControls();
    Game.save();
  }

  function renderBlindSelect() {
    const s = G.st;
    const infos = [0, 1, 2].map((i) => E.blindInfo(s, i));
    $('#blindsel').innerHTML = '<div class="bs-title">选择盲注</div><div class="bs-row">' + infos.map((info, i) => {
      const state = i < s.blindIndex ? 'done' : i === s.blindIndex ? 'current' : 'upcoming';
      let actions;
      if (state === 'current') {
        actions = `<div class="bs-actions"><button class="btn primary" data-act="select-blind">开始</button>${
          i < 2 ? '<button class="btn" data-act="skip-blind">跳过 <span class="tag-ico">🏷️</span></button>' : ''}</div>`;
      } else {
        actions = `<div class="bs-state">${state === 'done' ? '已通过' : '即将到来'}</div>`;
      }
      return `<div class="bs-card ${state}" style="--b1:${info.palette[1]};--b2:${info.palette[2]}">
        <div class="bs-head"><span>${info.name}</span></div>
        <div class="bs-emoji">${info.emoji}</div>
        <div class="bs-desc">${esc(info.desc).replace(/\n/g, '<br>')}${info.disabled ? '<br><em>（希科：Boss 效果已失效）</em>' : ''}</div>
        <div class="bs-target"><span>至少得分</span><b class="num">${fmt(info.target)}</b></div>
        <div class="bs-reward">奖励 <b>$${info.reward}</b></div>
        ${actions}
      </div>`;
    }).join('') + '</div>';
  }

  async function startBlind() {
    const s = G.st;
    if (G.busy || !s || s.phase !== 'select') return;
    G.busy = true;
    try {
      show(null);
      G.sel.clear();
      const info = E.startBlind(s);
      UI.clearCards();
      UI.setBlind(info);
      UI.setScore(0, false);
      UI.setLeft();
      UI.renderHands();
      UI.layoutTray();
      BG.setPalette(info.palette);
      A.music.setMood(info.boss ? 'boss' : 'normal');
      updateControls();
      if (info.boss) A.sfx.boss(); else A.sfx.blind();
      if (info.boss) { UI.shake(10, 500); BG.boost(0.8); }
      await UI.banner((info.emoji ? info.emoji + ' ' : '') + info.name, info.desc, info.boss ? 'boss' : info.index === 1 ? 'big' : 'small');
      await UI.deal(s.hand);
      UI.setLeft();
    } finally {
      G.busy = false;
      updateControls();
    }
  }

  function onSkip() {
    const s = G.st;
    if (G.busy || !s || s.phase !== 'select') return;
    const r = E.skipBlind(s);
    if (!r.ok) { A.sfx.error(); UI.toast(r.msg); return; }
    A.sfx.tarot();
    UI.modal(`<div class="tag-reveal">
      <div class="tr-emoji">${r.tag.emoji}</div>
      <div class="tr-name">${r.tag.name}</div>
      <div class="tr-desc">${r.tag.desc}</div>
      <button class="btn primary" data-act="modal-close">好的</button>
    </div>`, 'small');
    for (const st of r.steps) {
      if (st.t === 'money') { UI.syncMoney(true); UI.bumpMoney(); A.sfx.coin(); }
      if (st.t === 'levelup') { UI.renderHands(); A.sfx.levelup(); }
    }
    enterBlindSelect();
  }

  /* ------------------------------ 出牌 / 弃牌 ------------------------------ */
  function updateControls() {
    const s = G.st;
    const ids = Array.from(G.sel);
    const inBlind = !!s && s.phase === 'blind' && !G.busy;
    const play = $('#btn-play'), disc = $('#btn-discard');
    if (play) play.disabled = !inBlind || !ids.length || s.handsLeft <= 0;
    if (disc) disc.disabled = !inBlind || !ids.length || s.discardsLeft <= 0;
    const pv = $('#preview');
    if (pv) {
      if (inBlind && ids.length) {
        const p = E.preview(s, ids);
        pv.innerHTML = `<span class="pv-name">${p.name}</span><span class="pv-lvl">Lv.${p.level}</span>`
          + `<span class="pv-c num">${fmt(p.chips)}</span><span class="pv-x">×</span><span class="pv-m num">${fmt(p.mult)}</span>`
          + (p.debuffed ? '<span class="pv-warn">无效</span>' : '');
        pv.classList.add('show');
        UI.setActiveHand(p.type);
      } else {
        pv.classList.remove('show');
        UI.setActiveHand(null);
      }
    }
    const c = $('#controls');
    if (c) c.classList.toggle('off', !(s && s.phase === 'blind'));
    const dp = $('#deckpile');
    if (dp) dp.classList.toggle('off', !(s && s.phase === 'blind'));
  }

  Game.toggleSelect = function (uid) {
    const s = G.st;
    if (!s || G.busy || s.phase !== 'blind') return;
    const card = s.hand.find((c) => c.uid === uid);
    if (!card) return;
    if (G.sel.has(uid)) {
      G.sel.delete(uid);
      A.sfx.deselect();
    } else {
      if (G.sel.size >= 5) {
        UI.wobble(UI.cardEl(card));
        A.sfx.error();
        UI.toast('最多选择 5 张牌');
        return;
      }
      G.sel.add(uid);
      A.sfx.select();
    }
    UI.layoutHand(null, 170);
    updateControls();
  };

  function selectAll() {
    const s = G.st;
    if (!s || G.busy || s.phase !== 'blind') return;
    if (G.sel.size >= Math.min(5, s.hand.length)) G.sel.clear();
    else s.hand.slice(0, 5).forEach((c) => G.sel.add(c.uid));
    A.sfx.select();
    UI.layoutHand(null, 170);
    updateControls();
  }

  function onSort(by) {
    const s = G.st;
    if (!s || G.busy || s.phase !== 'blind') return;
    E.sortHand(s, by);
    A.sfx.card();
    UI.layoutHand(null, 260);
  }

  async function onPlay() {
    const s = G.st;
    if (G.busy || !s || s.phase !== 'blind') return;
    const ids = s.hand.filter((c) => G.sel.has(c.uid)).map((c) => c.uid);
    const res = E.beginPlay(s, ids);
    if (!res.ok) { A.sfx.error(); UI.toast(res.msg); return; }
    G.busy = true;
    updateControls();
    try {
      await animatePlay(res);
    } catch (err) {
      console.error(err);
    } finally {
      G.busy = false;
      updateControls();
    }
  }

  async function animatePlay(res) {
    const s = G.st;
    const played = s.played.slice();
    const n = played.length;
    G.sel.clear();
    UI.hideTip();
    A.sfx.play();
    UI.setLeft();
    updateControls();
    UI.layoutHand(null, 260);
    played.forEach((c, i) => {
      const el = UI.cardEl(c);
      el._zone = 'played';
      el.classList.remove('selected');
      UI.place(el, UI.playSlot(i, n), 300);
    });
    await UI.sleep(330);

    let flipped = false;
    for (const c of played) {
      if (c.faceDown) {
        c.faceDown = false;
        const el = UI.cardEl(c);
        el.classList.remove('facedown');
        flipped = true;
      }
    }
    if (flipped) { A.sfx.flip(); await UI.sleep(320); }

    await runSteps(res.steps);

    const c = E.commitPlay(s, res);
    noteBest(false);
    if (c.roundScore > s.target && res.total > 0) {
      const p = FX.vp($('#pl-score'));
      FX.coins(p.x, p.y, 6, p);
    }
    await UI.setScore(c.roundScore, true);
    UI.syncMoney(false);

    if (c.armLevel) {
      UI.toast(`💪 手臂：「${D.HANDS[c.armLevel.type].name}」降到 Lv.${c.armLevel.level}`);
      UI.renderHands();
    }

    const pile = { x: UI.L.deck.x, y: UI.L.deck.y, scale: 0.8, z: 400 };
    UI.hideScoreBox();
    if (c.won) {
      played.forEach((card, i) => {
        const el = UI.cardEls.get(card.uid);
        if (el) UI.place(el, { x: el._pos.x, y: el._pos.y - 260 - i * 12, rot: (Math.random() - 0.5) * 60, scale: 0.7, z: 400 }, 440);
      });
      await UI.sleep(380);
      played.forEach((card) => UI.removeEl(UI.cardEls.get(card.uid)));
      UI.clearCards();
    } else {
      played.forEach((card) => {
        const el = UI.cardEls.get(card.uid);
        if (el) UI.place(el, Object.assign({}, pile, { rot: (Math.random() - 0.5) * 40 }), 320);
      });
      await UI.sleep(320);
      played.forEach((card) => UI.removeEl(UI.cardEls.get(card.uid)));
    }

    if (c.hooked.length) {
      UI.toast('🪝 钩子：随机弃掉了 2 张手牌');
      c.hooked.forEach((card) => {
        const el = UI.cardEl(card);
        el._zone = 'played';
        el.classList.remove('selected');
        UI.place(el, Object.assign({}, pile, { rot: (Math.random() - 0.5) * 40 }), 320);
      });
      UI.layoutHand(null, 260);
      await UI.sleep(340);
      c.hooked.forEach((card) => UI.removeEl(UI.cardEls.get(card.uid)));
    }

    UI.setLeft();
    if (!c.won) await UI.deal(c.drawn);
    UI.setLeft();
    UI.renderHands();
    if (c.won) await winBlind();
    else if (c.lost) await loseRun();
  }

  async function onDiscard() {
    const s = G.st;
    if (G.busy || !s || s.phase !== 'blind') return;
    const ids = s.hand.filter((c) => G.sel.has(c.uid)).map((c) => c.uid);
    const res = E.discard(s, ids);
    if (!res.ok) { A.sfx.error(); UI.toast(res.msg); return; }
    G.busy = true;
    updateControls();
    try {
      G.sel.clear();
      UI.hideTip();
      A.sfx.discard();
      UI.setLeft();
      const pile = { x: UI.L.deck.x, y: UI.L.deck.y, scale: 0.8, z: 400 };
      res.cards.forEach((c) => {
        const el = UI.cardEl(c);
        el._zone = 'played';
        el.classList.remove('selected');
        UI.place(el, Object.assign({}, pile, { rot: (Math.random() - 0.5) * 50 }), 300);
      });
      UI.layoutHand(null, 260);
      await UI.sleep(340);
      res.cards.forEach((c) => UI.removeEl(UI.cardEls.get(c.uid)));
      await runSteps(res.steps);
      UI.syncMoney(false);
      UI.setLeft();
      await UI.deal(res.drawn);
      UI.setLeft();
    } catch (err) {
      console.error(err);
    } finally {
      G.busy = false;
      updateControls();
    }
  }

  /* ------------------------------ 计分动画 ------------------------------ */
  async function runSteps(steps) {
    let combo = 0;
    for (const s of steps) {
      switch (s.t) {
        case 'hand': {
          UI.showScoreBox(s);
          const set = new Set(s.scoring);
          G.st.played.forEach((c) => {
            const el = UI.cardEls.get(c.uid);
            if (el) el.classList.toggle('dim', !set.has(c.uid));
          });
          UI.bump(UI.scoreBox(), 1.1);
          A.sfx.select();
          await UI.sleep(520);
          break;
        }
        case 'card': {
          const el = UI.cardEls.get(s.card);
          if (el) UI.pop(el, 1.2);
          await UI.sleep(130);
          break;
        }
        case 'chips': {
          const el = srcEl(s);
          if (el) { UI.pop(el, 1.22); UI.floatAt(el, '+' + fmt(s.n), 'chips'); }
          UI.setChips(s.chips);
          UI.bump(UI.chipsBox(), 1.28);
          A.sfx.chip(combo++);
          await UI.sleep(250);
          break;
        }
        case 'mult': {
          const el = srcEl(s);
          if (el) { UI.pop(el, 1.26); UI.floatAt(el, '+' + fmt(s.n), 'mult'); }
          UI.setMult(s.mult);
          UI.bump(UI.multBox(), 1.32);
          A.sfx.mult(combo++);
          await UI.sleep(270);
          break;
        }
        case 'xmult': {
          const el = srcEl(s);
          if (el) {
            UI.pop(el, 1.42, 330);
            UI.floatAt(el, '×' + trim(s.n), 'xmult', { dur: 1000 });
            const p = FX.vp(el);
            FX.burst(p.x, p.y, { n: 24, colors: ['#c084fc', '#fff', '#ffd166', '#ff8fab'], speed: [3, 11], life: [0.3, 0.75], size: [2, 5], type: 'star' });
          }
          UI.setMult(s.mult);
          UI.bump(UI.multBox(), 1.48);
          const mp = FX.vp(UI.multBox());
          FX.ring(mp.x, mp.y, '#ff4b5c', 200, 0.4);
          UI.shake(5, 220);
          BG.boost(0.35);
          A.sfx.xmult(combo++);
          await UI.sleep(430);
          break;
        }
        case 'money': {
          const el = srcEl(s) || UI.scoreBox();
          const neg = s.n < 0;
          UI.floatAt(el, (neg ? '-$' : '+$') + fmt(Math.abs(s.n)), neg ? 'loss' : 'money');
          if (neg) {
            A.sfx.error();
          } else {
            const p = FX.vp(el);
            FX.coins(p.x, p.y, clamp(Math.round(2 + s.n / 6), 2, 9), FX.vp(UI.moneyEl()));
            A.sfx.coin();
            UI.bumpMoney();
          }
          UI.addMoney(s.n);
          await UI.sleep(310);
          break;
        }
        case 'joker': {
          const el = UI.itemEls.get(s.joker);
          if (el) { UI.jokerTrigger(el); A.sfx.joker(s.joker, combo); }
          await UI.sleep(150);
          break;
        }
        case 'retrigger': {
          const el = UI.cardEls.get(s.card);
          if (el) {
            UI.cardFlash(el);
            UI.pop(el, 1.18);
            UI.floatAt(el, '重触发!', 'info', { dy: -34, dur: 620 });
          }
          A.sfx.retrigger(combo);
          await UI.sleep(190);
          break;
        }
        case 'debuff': {
          const el = UI.cardEls.get(s.card);
          if (el) { UI.wobble(el); UI.floatAt(el, '无效', 'debuff'); }
          A.sfx.error();
          await UI.sleep(230);
          break;
        }
        case 'held': {
          const el = UI.cardEls.get(s.card);
          if (el) { UI.pop(el, 1.2); UI.cardFlash(el); }
          await UI.sleep(110);
          break;
        }
        case 'shatter': {
          const el = UI.cardEls.get(s.card);
          if (el) {
            const p = FX.vp(el);
            FX.shards(p.x, p.y, 32);
            FX.burst(p.x, p.y, { n: 14, colors: ['#e0f7ff', '#9fdcff', '#fff'], speed: [3, 9], life: [0.3, 0.7] });
            UI.removeEl(el);
          }
          A.sfx.shatter();
          UI.shake(7, 260);
          await UI.sleep(330);
          break;
        }
        case 'addCard': {
          const el = UI.cardEls.get(s.from);
          if (el && el.animate) {
            const g = el.cloneNode(true);
            g.classList.remove('selected', 'dim');
            FX.vp(el);
            $('#fx').appendChild(g);
            const from = el._pos;
            g.style.transform = `translate(${from.x}px,${from.y}px) rotate(0deg) scale(1.12)`;
            g.style.zIndex = 500;
            requestAnimationFrame(() => g.animate([
              { transform: g.style.transform, opacity: 1 },
              { transform: `translate(${UI.L.deck.x}px,${UI.L.deck.y}px) rotate(25deg) scale(.6)`, opacity: 0.3 },
            ], { duration: 460 / UI.speed, easing: 'ease-in', fill: 'forwards' }).onfinish = () => g.remove());
          }
          UI.toast('🧬 新牌已加入牌组');
          A.sfx.card();
          await UI.sleep(400);
          break;
        }
        case 'total':
          await showTotal(s);
          break;
        default:
          break;
      }
    }
  }

  async function showTotal(s) {
    UI.showTotal(s.total);
    const box = $('.sb-total', UI.scoreBox());
    UI.bump(box, 1.5);
    const big = s.total >= 1000, huge = s.total >= 10000;
    A.sfx.boom(big);
    const p = FX.vp(box);
    FX.ring(p.x, p.y, '#ffd166', huge ? 540 : big ? 380 : 240, 0.5);
    FX.burst(p.x, p.y, {
      n: huge ? 70 : big ? 40 : 20, colors: ['#ffd166', '#fff', '#ff8fab', '#2aa8ff', '#b46bff'],
      speed: [4, huge ? 22 : 12], life: [0.4, 1.0], size: [3, 7], type: 'star',
    });
    if (big) {
      UI.shake(huge ? 16 : 9, huge ? 520 : 360);
      UI.flash('#fff', huge ? 0.5 : 0.26);
      BG.boost(huge ? 1 : 0.6);
      BG.flash(huge ? 0.3 : 0.12);
    }
    if (huge) FX.confetti(60, p.x, p.y);
    await UI.sleep(big ? 900 : 650);
  }

  /* ------------------------------ 结算 / 商店 ------------------------------ */
  async function winBlind() {
    const s = G.st;
    A.sfx.win();
    UI.flash('#fff', 0.4);
    BG.boost(1);
    BG.flash(0.3);
    FX.confetti(150);
    UI.shake(8, 400);
    await UI.stamp('盲注击败！', 'win');
    const c = E.cashOut(s);
    if (!c.ok) return;
    UI.clearCards();
    UI.layoutTray();
    UI.renderVouchers();
    UI.renderHands();
    if (c.final) { await victory(); return; }
    await cashOut(c);
    enterShop();
  }

  async function cashOut(c) {
    const el = $('#cashout');
    el.innerHTML = `<div class="co-panel">
      <div class="co-title">结算</div>
      <div class="co-items"></div>
      <div class="co-total"><span>合计</span><b class="num">+$0</b></div>
    </div>`;
    show('cashout');
    const list = $('.co-items', el);
    let sum = 0;
    for (const it of c.items) {
      const row = h('div', 'co-row', `<span>${esc(it.label)}</span><b class="num">+$${it.n}</b>`);
      list.appendChild(row);
      sum += it.n;
      A.sfx.tick();
      if (it.joker != null) {
        const jel = UI.itemEls.get(it.joker);
        if (jel) { UI.jokerTrigger(jel); UI.floatAt(jel, '+$' + it.n, 'money'); }
      }
      await UI.sleep(200);
    }
    for (const uid of c.destroyed) {
      const jel = UI.itemEls.get(uid);
      if (jel) {
        const p = FX.vp(jel);
        FX.shards(p.x, p.y, 24);
        UI.removeEl(jel);
      }
      UI.toast('🍌 大麦克香蕉消失了');
      A.sfx.shatter();
    }
    $('.co-total b', el).textContent = '+$' + sum;
    A.sfx.coin();
    UI.bumpMoney();
    const mp = FX.vp(UI.moneyEl());
    FX.coins(mp.x - 40, mp.y + 40, 8, mp);
    await UI.syncMoney(true);
    await UI.sleep(700);
    show(null);
  }

  function enterShop() {
    const s = G.st;
    UI.clearCards();
    UI.hideScoreBox();
    UI.layoutTray();
    UI.renderVouchers();
    UI.renderHands();
    const next = nextBlindInfo();
    const lim = E.roundLimits(s, next);
    s.handsLeft = lim.hands; s.discardsLeft = lim.discards; // 面板上提前显示下一盲注的次数
    UI.setBlind(next);
    UI.setScore(0, false);
    UI.syncMoney(false);
    UI.setLeft();
    BG.setPalette(PAL.shop);
    A.music.setMood('shop');
    renderShop();
    show('shop');
    updateControls();
    Game.save();
  }

  function renderShop() {
    const s = G.st, shop = s.shop;
    const items = shop.jokers.concat(shop.consumables, shop.voucher ? [shop.voucher] : []);
    const slots = UI.shopSlots(items.length);
    UI.clearItems('shop');
    const cost = E.rerollCost(s);
    const el = $('#shop');
    el.innerHTML = `
      <div class="shop-sign"><b>商店</b><span>SHOP</span></div>
      <div class="shop-tip">鼠标悬停查看详情 · 点击「购买」</div>
      ${slots.map((p) => `<div class="slot shop-slot" style="left:${p.x}px;top:${p.y}px"></div>`).join('')}
      <button class="btn reroll" data-act="reroll" style="left:${slots[0].x}px;top:${slots[0].y + 198}px">🎲 重掷 <b>${cost === 0 ? '免费' : '$' + cost}</b></button>
      <button class="btn big primary next" data-act="next">下一回合 ▶</button>`;
    items.forEach((it, i) => {
      const e = UI.itemEl(it);
      e._where = 'shop';
      e._zone = 'shop';
      e._new = false;
      UI.syncItem(e, it);
      UI.placeNow(e, slots[i]);
      UI.pop(e, 1.12, 260);
    });
    UI.refreshPrices();
  }

  function onReroll() {
    const s = G.st;
    if (G.busy || !s || s.phase !== 'shop') return;
    const r = E.reroll(s);
    if (!r.ok) { A.sfx.error(); UI.toast(r.msg); return; }
    A.sfx.reroll();
    UI.hideTip();
    renderShop();
    UI.syncMoney(true);
  }

  function onNext() {
    const s = G.st;
    if (G.busy || !s || s.phase !== 'shop') return;
    A.sfx.click();
    UI.hideTip();
    UI.clearItems('shop');
    E.advance(s);
    enterBlindSelect();
  }

  function onBuy(kind, uid) {
    const s = G.st;
    if (G.busy || !s || s.phase !== 'shop') return;
    const shop = s.shop;
    let index = -1;
    if (kind === 'voucher') { if (shop.voucher && shop.voucher.uid === +uid) index = 0; }
    else index = (kind === 'joker' ? shop.jokers : shop.consumables).findIndex((x) => x.uid === +uid);
    const r = E.buy(s, kind, index);
    if (!r.ok) { A.sfx.error(); UI.toast(r.msg); return; }
    A.sfx.buy();
    UI.hideTip();
    const el = UI.itemEls.get(+uid);
    if (el) {
      const p = FX.vp(el);
      FX.burst(p.x, p.y, { n: 22, colors: ['#ffd166', '#fff', '#4ade80'], speed: [3, 9], life: [0.3, 0.7] });
      FX.ring(p.x, p.y, '#ffd166', 150, 0.35);
    }
    if (kind === 'voucher') {
      const v = D.VOUCHERS[r.item.id];
      UI.toast(`${v.emoji} ${v.name} 已生效`);
      UI.renderVouchers();
      if (el && el.animate) {
        el.animate([{ opacity: 1, transform: el.style.transform }, { opacity: 0, transform: el.style.transform + ' scale(1.5)' }], { duration: 280 / UI.speed, fill: 'forwards' });
      }
      setTimeout(() => UI.removeEl(el), 300 / UI.speed);
    }
    UI.layoutTray(320);
    renderShop();
    UI.syncMoney(true);
    UI.setLeft();
  }

  function onSell(uid) {
    const s = G.st;
    if (G.busy || !s) return;
    const i = s.jokers.findIndex((j) => j.uid === +uid);
    if (i < 0) return;
    const el = UI.itemEls.get(+uid);
    const r = E.sellJoker(s, i);
    if (!r.ok) return;
    A.sfx.sell();
    UI.hideTip();
    if (el) {
      const p = FX.vp(el);
      FX.coins(p.x, p.y, 5, FX.vp(UI.moneyEl()));
      if (el.animate) {
        el.animate([{ opacity: 1, transform: el.style.transform }, { opacity: 0, transform: el.style.transform + ' scale(.3)' }], { duration: 260 / UI.speed, fill: 'forwards' });
      }
      setTimeout(() => UI.removeEl(el), 280 / UI.speed);
    }
    setTimeout(() => { UI.layoutTray(260); UI.setLeft(); }, 60);
    UI.syncMoney(true);
  }

  /* ------------------------------ 消耗牌 ------------------------------ */
  async function onUse(uid) {
    const s = G.st;
    if (G.busy || !s) return;
    const i = s.consumables.findIndex((c) => c.uid === +uid);
    if (i < 0) return;
    const ids = s.hand.filter((c) => G.sel.has(c.uid)).map((c) => c.uid);
    const r = E.useConsumable(s, i, ids);
    if (!r.ok) { A.sfx.error(); UI.toast(r.msg); return; }
    G.busy = true;
    updateControls();
    try {
      UI.hideTip();
      const el = UI.itemEls.get(+uid);
      const origin = el || UI.scoreBox();
      if (el) {
        UI.pop(el, 1.5, 400);
        const p = FX.vp(el);
        FX.ring(p.x, p.y, r.kind === 'planet' ? '#60a5fa' : '#c084fc', 220, 0.45);
        FX.burst(p.x, p.y, { n: 26, colors: r.kind === 'planet' ? ['#93c5fd', '#fff', '#fde047'] : ['#c084fc', '#fff', '#f9a8d4'], speed: [3, 10], life: [0.3, 0.8], type: 'star' });
      }
      if (r.kind === 'planet') A.sfx.levelup(); else A.sfx.tarot();
      await UI.sleep(160);
      await runConsumable(r.steps, origin);
      // 用掉的消耗牌从托盘里移除（用完才会走到这里；被「愚者」等换掉的也一样）
      if (el && !s.consumables.some((c) => c.uid === +uid)) UI.removeEl(el);
      G.sel.clear();
      UI.layoutHand();
      UI.layoutTray();
      UI.renderHands();
      UI.renderVouchers();
      UI.setLeft();
      UI.syncMoney(false);
    } catch (err) {
      console.error(err);
    } finally {
      G.busy = false;
      updateControls();
    }
  }

  async function runConsumable(steps, origin) {
    const s = G.st;
    for (const st of steps) {
      switch (st.t) {
        case 'money':
          UI.floatAt(origin, '+$' + fmt(st.n), 'money');
          FX.coins(FX.vp(origin).x, FX.vp(origin).y, 6, FX.vp(UI.moneyEl()));
          UI.addMoney(st.n);
          UI.bumpMoney();
          A.sfx.coin();
          await UI.sleep(320);
          break;
        case 'enhance': {
          const card = s.hand.find((c) => c.uid === st.card);
          const el = UI.cardEls.get(st.card);
          if (card && el) {
            UI.cardEl(card);
            UI.pop(el, 1.3, 380);
            UI.cardFlash(el);
            UI.floatAt(el, D.ENHANCEMENTS[st.enh].name, 'info', { dy: -40 });
          }
          await UI.sleep(240);
          break;
        }
        case 'suit':
        case 'rank':
        case 'clone': {
          const card = s.hand.find((c) => c.uid === st.card);
          const el = UI.cardEls.get(st.card);
          if (card && el) {
            UI.cardEl(card);
            UI.pop(el, 1.3, 380);
            UI.cardFlash(el);
          }
          await UI.sleep(240);
          break;
        }
        case 'destroy': {
          const el = UI.cardEls.get(st.card);
          if (el) {
            const p = FX.vp(el);
            FX.shards(p.x, p.y, 20);
            FX.burst(p.x, p.y, { n: 16, colors: ['#ff4b5c', '#fff', '#ffd166'], speed: [3, 9], life: [0.3, 0.7] });
            UI.removeEl(el);
            UI.layoutHand();
          }
          A.sfx.shatter();
          UI.shake(6, 240);
          await UI.sleep(300);
          break;
        }
        case 'levelup': {
          const names = st.hands.map((x) => D.HANDS[x].name).join('、');
          UI.toast(`🪐 ${names} 升到 Lv.${st.level}`);
          const row = $(`#hand-list .hr[data-hand="${st.hands[0]}"]`);
          if (row) UI.bump(row, 1.15);
          UI.renderHands();
          await UI.sleep(300);
          break;
        }
        case 'addJoker': {
          const d = D.JOKERS[st.id];
          UI.toast(`${d.emoji} 获得小丑牌：${d.name}`);
          await UI.sleep(260);
          break;
        }
        case 'addConsumable':
          await UI.sleep(200);
          break;
        case 'edition': {
          const el = UI.itemEls.get(st.joker);
          const inst = s.jokers.find((j) => j.uid === st.joker);
          if (inst && el) {
            UI.syncItem(el, inst);
            UI.pop(el, 1.4, 400);
            const p = FX.vp(el);
            FX.burst(p.x, p.y, { n: 30, colors: ['#fff', '#ffd166', '#c084fc', '#4ade80'], speed: [3, 10], life: [0.4, 0.9], type: 'star' });
          }
          UI.toast(`✨ 获得${D.EDITIONS[st.ed].name}版本！`);
          A.sfx.levelup();
          await UI.sleep(360);
          break;
        }
        case 'fail':
          UI.toast(st.msg);
          A.sfx.error();
          await UI.sleep(300);
          break;
        case 'joker': {
          const el = UI.itemEls.get(st.joker);
          if (el) { UI.jokerTrigger(el); A.sfx.joker(st.joker, 3); }
          await UI.sleep(160);
          break;
        }
        default:
          break;
      }
    }
  }

  /* ------------------------------ 结局 ------------------------------ */
  async function loseRun() {
    A.sfx.lose();
    UI.shake(14, 700);
    UI.flash('#ff0033', 0.45);
    BG.setPalette(PAL.lose);
    A.music.setMood('title');
    noteBest(false);
    clearSave();
    await UI.sleep(950);
    showEnd(false);
  }

  async function victory() {
    A.sfx.victory();
    FX.confetti(280);
    BG.setPalette(PAL.win);
    BG.boost(1);
    A.music.setMood('title');
    noteBest(true);
    Game.save();
    await UI.sleep(600);
    showEnd(true);
  }

  function showEnd(won) {
    const s = G.st;
    const t = s.stats;
    const rows = [
      ['到达底注', `${s.ante} / ${E.MAX_ANTE}${s.endless ? '（无尽）' : ''}`],
      ['击败盲注', t.blindsCleared],
      ['打出牌型', t.hands],
      ['弃牌次数', t.discards],
      ['最高单手', t.bestHand ? `${t.bestHand.name} · ${fmt(t.bestHand.score)}` : '—'],
      ['累计收入', '$' + fmt(t.moneyEarned)],
      ['拥有小丑', s.jokers.length],
      ['牌组张数', s.deck.length],
      ['种子', s.seed],
    ];
    $('#end').innerHTML = `<div class="end-panel ${won ? 'won' : 'lost'}">
      <div class="end-title">${won ? '通关！' : '游戏结束'}</div>
      <div class="end-sub">${won ? '你击败了第 8 底注的 Boss' : `倒在了「${E.blindInfo(s).name}」`}</div>
      <div class="end-stats">${rows.map((r) => `<div class="es"><span>${r[0]}</span><b>${esc(r[1])}</b></div>`).join('')}</div>
      <div class="end-jokers">${s.jokers.map((j) => `<span data-tip="<div class='tt-title'>${D.JOKERS[j.id].name}</div>">${D.JOKERS[j.id].emoji}</span>`).join('')}</div>
      <div class="end-actions">
        ${won ? '<button class="btn big primary" data-act="endless">无尽模式</button>' : ''}
        <button class="btn big primary" data-act="new">再来一局</button>
        <button class="btn big" data-act="title">返回标题</button>
      </div>
    </div>`;
    $('#game').classList.add('dim');
    show('end');
  }

  function onEndless() {
    const s = G.st;
    if (!s || s.phase !== 'won') return;
    const r = E.continueEndless(s);
    if (!r.ok) return;
    $('#game').classList.remove('dim');
    A.sfx.blind();
    enterShop();
  }

  /* ------------------------------ 弹窗：牌组 / 信息 / 选项 / 玩法 ------------------------------ */
  function bySuitRank(a, b) {
    const o = { S: 0, H: 1, C: 2, D: 3 };
    return o[a.suit] - o[b.suit] || b.rank - a.rank;
  }
  function miniCard(c) {
    const s = G.st;
    const deb = E.isDebuffed(s, c);
    return `<div class="mini${deb ? ' debuffed' : ''}"><div class="pcard-face ${UI.faceClasses(c)}">${UI.cardFaceHTML(c)}</div></div>`;
  }
  function openDeck(tab) {
    const s = G.st;
    if (!s) return;
    const all = s.deck.slice().sort(bySuitRank);
    const rest = (s.phase === 'blind' ? s.drawPile.slice() : all.slice()).sort(bySuitRank);
    const list = tab === 'rest' ? rest : all;
    const counts = D.SUITS.map((x) => `<span class="suit-${D.SUIT_INFO[x].color}">${D.SUIT_INFO[x].sym} ${list.filter((c) => c.suit === x).length}</span>`).join('');
    UI.modal(`<div class="m-head"><span>牌组</span><div class="seg">
        <button class="btn sm${tab !== 'rest' ? ' on' : ''}" data-act="deck" data-tab="all">全部 ${all.length}</button>
        <button class="btn sm${tab === 'rest' ? ' on' : ''}" data-act="deck" data-tab="rest">牌堆剩余 ${rest.length}</button>
      </div><button class="btn sm" data-act="modal-close">✕</button></div>
      <div class="deck-counts">${counts}</div>
      <div class="deck-grid-cards">${list.map(miniCard).join('')}</div>`, 'wide');
  }

  function openInfo() {
    const s = G.st;
    if (!s) return;
    const t = s.stats;
    const rows = [
      ['种子', s.seed], ['牌组', D.DECKS[s.deckId].name],
      ['进度', `底注 ${s.ante} / ${E.MAX_ANTE} · 回合 ${s.round}`],
      ['出牌 / 弃牌', `${t.hands} / ${t.discards}`],
      ['打出 / 弃掉 / 摧毁牌数', `${t.cardsPlayed} / ${t.cardsDiscarded} / ${t.cardsDestroyed}`],
      ['最高单手', t.bestHand ? `${t.bestHand.name} · ${fmt(t.bestHand.score)}` : '—'],
      ['收入 / 消费', `$${fmt(t.moneyEarned)} / $${fmt(t.moneySpent)}`],
      ['小丑牌 / 消耗牌', `${s.jokers.length} / ${s.consumables.length}`],
      ['优惠券', s.vouchers.length ? s.vouchers.map((id) => D.VOUCHERS[id].emoji + D.VOUCHERS[id].name).join('、') : '无'],
    ];
    UI.modal(`<div class="m-head"><span>对局信息</span><button class="btn sm" data-act="modal-close">✕</button></div>
      <div class="info-rows">${rows.map((r) => `<div class="ir"><span>${r[0]}</span><b>${esc(r[1])}</b></div>`).join('')}</div>
      <div class="info-jokers">${s.jokers.map((j) => `<span data-tip="<div class='tt-title'>${D.JOKERS[j.id].name}</div><div class='tt-desc'>${esc(D.JOKERS[j.id].desc(j, s)).replace(/\n/g, '<br>')}</div>">${D.JOKERS[j.id].emoji}</span>`).join('')}</div>`, '');
  }

  function openOptions() {
    const inRun = !!G.st;
    UI.modal(`<div class="m-head"><span>选项</span><button class="btn sm" data-act="modal-close">✕</button></div>
      <div class="opt-rows">
        <div class="or"><span>动画速度</span><div class="seg">
          ${[1, 2, 4].map((v) => `<button class="btn sm${opt.speed === v ? ' on' : ''}" data-act="opt" data-k="speed" data-v="${v}">${v}×</button>`).join('')}
        </div></div>
        <div class="or"><span>音乐音量</span><input type="range" min="0" max="100" value="${Math.round(opt.music * 100)}" data-opt="music"></div>
        <div class="or"><span>音效音量</span><input type="range" min="0" max="100" value="${Math.round(opt.sfx * 100)}" data-opt="sfx"></div>
        <div class="or"><span>CRT 滤镜</span><div class="seg">
          <button class="btn sm${opt.crt ? ' on' : ''}" data-act="opt" data-k="crt" data-v="1">开</button>
          <button class="btn sm${!opt.crt ? ' on' : ''}" data-act="opt" data-k="crt" data-v="0">关</button>
        </div></div>
        <div class="or"><span>屏幕震动</span><div class="seg">
          <button class="btn sm${opt.shake ? ' on' : ''}" data-act="opt" data-k="shake" data-v="1">开</button>
          <button class="btn sm${!opt.shake ? ' on' : ''}" data-act="opt" data-k="shake" data-v="0">关</button>
        </div></div>
        <div class="or"><span>全部静音</span><div class="seg">
          <button class="btn sm${!opt.muted ? ' on' : ''}" data-act="opt" data-k="muted" data-v="0">关</button>
          <button class="btn sm${opt.muted ? ' on' : ''}" data-act="opt" data-k="muted" data-v="1">开</button>
        </div></div>
      </div>
      <div class="opt-foot">
        ${inRun ? '<button class="btn" data-act="quit">返回标题（进度保留）</button>' : ''}
        <button class="btn primary" data-act="modal-close">完成</button>
      </div>`, '');
  }

  function openHelp() {
    UI.modal(`<div class="m-head"><span>玩法说明</span><button class="btn sm" data-act="modal-close">✕</button></div>
      <div class="help">
        <p><b>目标</b>　打出牌型，让「筹码 × 倍率」超过盲注的目标得分，连过 8 个底注。</p>
        <p><b>回合</b>　每回合 4 次出牌、3 次弃牌。选中 1~5 张牌，点「出牌」或「弃牌」。</p>
        <p><b>牌型</b>　同花顺 &gt; 四条 &gt; 葫芦 &gt; 同花 &gt; 顺子 &gt; 三条 &gt; 两对 &gt; 对子 &gt; 高牌。只有组成牌型的牌才计分。</p>
        <p><b>计分顺序</b>　打出的牌（从左到右）→ 手牌中的牌 → 小丑牌（从左到右）。把 <span class="c-mult">+倍率</span> 放在 <span class="c-xmult">×倍率</span> 左边，收益更高。</p>
        <p><b>小丑牌</b>　改变规则的被动道具，最多 5 张，可以拖动调整顺序。悬停可查看说明或出售。</p>
        <p><b>塔罗牌 / 星球牌</b>　一次性消耗品。星球牌升级牌型；塔罗牌强化、修改或摧毁手牌——先选中手牌，再点「使用」。</p>
        <p><b>商店</b>　击败盲注后进入，可以买小丑牌、消耗牌和优惠券，也可以出售小丑牌换钱。</p>
        <p><b>跳过</b>　小盲注和大盲注可以跳过，换取一个随机标签。</p>
        <p><b>快捷键</b>　空格 出牌 · D 弃牌 · A 全选 · R / S 排序 · M 静音 · Esc 关闭</p>
      </div>`, 'wide');
  }

  /* ------------------------------ 动作分发 ------------------------------ */
  Game.act = function (name, d) {
    switch (name) {
      case 'new': A.unlock(); A.sfx.click(); showDeckSelect(); break;
      case 'continue': A.unlock(); continueRun(); break;
      case 'title': A.sfx.click(); showTitle(); break;
      case 'pick-deck': G.deck = d.deck; A.sfx.select(); markDeck(); break;
      case 'start': startRun(); break;
      case 'select-blind': startBlind(); break;
      case 'skip-blind': onSkip(); break;
      case 'play': onPlay(); break;
      case 'discard': onDiscard(); break;
      case 'sort': onSort(d.sort); break;
      case 'reroll': onReroll(); break;
      case 'next': onNext(); break;
      case 'buy': onBuy(d.kind, d.uid); break;
      case 'sell': onSell(d.uid); break;
      case 'use': onUse(d.uid); break;
      case 'endless': onEndless(); break;
      case 'deck': A.sfx.click(); openDeck(d.tab || 'all'); break;
      case 'info': A.sfx.click(); openInfo(); break;
      case 'options': A.sfx.click(); openOptions(); break;
      case 'help': A.sfx.click(); openHelp(); break;
      case 'modal-close': A.sfx.click(); UI.closeModal(); break;
      case 'quit': A.sfx.click(); UI.closeModal(); showTitle(); break;
      case 'opt':
        if (d.k === 'speed') opt.speed = +d.v;
        else opt[d.k] = d.v === '1';
        applyOpt();
        A.sfx.click();
        openOptions();
        break;
      default: break;
    }
  };

  function bindEvents() {
    document.addEventListener('click', (e) => {
      const t = e.target.closest && e.target.closest('[data-act]');
      if (!t || t.disabled) return;
      A.unlock();
      Game.act(t.dataset.act, t.dataset);
      if (t.blur) t.blur();
    });
    document.addEventListener('pointerdown', () => A.unlock(), { passive: true });
    document.addEventListener('mouseover', (e) => {
      const t = e.target.closest && e.target.closest('.btn');
      if (t && t !== Game._hoverBtn) { Game._hoverBtn = t; A.sfx.hover(); }
      if (!t) Game._hoverBtn = null;
    });
    document.addEventListener('input', (e) => {
      const k = e.target.dataset && e.target.dataset.opt;
      if (!k) return;
      opt[k] = +e.target.value / 100;
      applyOpt();
    });
    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      A.unlock();
      if (e.key === 'Escape') {
        if (UI.closeModal()) { A.sfx.click(); return; }
      }
      if (e.key === 'm' || e.key === 'M') {
        opt.muted = !opt.muted;
        applyOpt();
        UI.toast(opt.muted ? '已静音' : '已取消静音');
        return;
      }
      if (UI.modalOpen()) return;
      const s = G.st;
      if (!s) return;
      if (s.phase === 'blind' && !G.busy) {
        if (e.code === 'Space' || e.key === 'Enter') { e.preventDefault(); onPlay(); }
        else if (e.key === 'd' || e.key === 'D') onDiscard();
        else if (e.key === 'a' || e.key === 'A') selectAll();
        else if (e.key === 'r' || e.key === 'R') onSort('rank');
        else if (e.key === 's' || e.key === 'S') onSort('suit');
      } else if (s.phase === 'select' && !G.busy && (e.code === 'Space' || e.key === 'Enter')) {
        e.preventDefault();
        startBlind();
      }
    });
    window.addEventListener('beforeunload', () => Game.save());
  }

  Game.boot = function () {
    applyOpt();
    buildScreens();
    bindEvents();
    showTitle();
  };

  /* 供调试 / 自动化测试使用 */
  Game._ = { startRun, enterShop, enterBlindSelect, startBlind, onPlay, onDiscard, renderShop, winBlind };
})();
