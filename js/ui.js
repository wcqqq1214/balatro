/* ==========================================================================
 *  界面层：DOM 构建、卡牌元素、布局、面板、提示框、拖拽与各种小动画
 * ========================================================================== */
(function () {
  'use strict';
  const B = window.B, D = B.data, E = B.engine;
  const UI = (B.ui = {});
  const W = 1600, H = 900, CW = 100, CH = 140;
  UI.W = W; UI.H = H; UI.CW = CW; UI.CH = CH;
  UI.speed = 1;
  UI.shakeOn = true;

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  function h(tag, cls, html) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }
  function fmt(n) {
    if (n == null || isNaN(n)) return '0';
    if (!isFinite(n)) return '∞';
    if (Math.abs(n) >= 1e15) return n.toExponential(2).replace('+', '');
    return Math.floor(n).toLocaleString('en-US');
  }
  function hash(str) {
    let x = 0;
    for (let i = 0; i < str.length; i++) x = (x * 31 + str.charCodeAt(i)) | 0;
    return Math.abs(x);
  }
  Object.assign(UI, { fmt, h, $, $$, clamp, esc, hash });

  const st = () => (B.game ? B.game.G.st : null);
  const sel = () => (B.game ? B.game.G.sel : null);
  const A = () => B.audio;

  /* 关键区域（舞台坐标系 1600×900） */
  const L = (UI.L = {
    hand: { cx: 800, y: 612, maxW: 850 },
    play: { cx: 800, y: 262, gap: 124, scale: 1.12 },
    tray: { x: 380, x2: 1236, y: 26 },
    shop: { cx: 800, y: 338, gap: 118 },
    deck: { x: 1130, y: 752 },
  });

  let stage, shakeEl, cardsLayer, fxLayer, modalLayer, tipEl, toastEl, flashEl, scale = 1;
  let trayEl, elTarget, elScore, elBar, elPct, elHands, elDiscards, elMoney, elAnte, elRound, elVouchers;
  let elBbName, elBbDesc, elBb, elDeckCount, sb, sbHand, sbLvl, sbChips, sbMult, sbTotal, sbChipsBox, sbMultBox;
  const cardEls = new Map();
  const itemEls = new Map();
  UI.cardEls = cardEls; UI.itemEls = itemEls;
  UI.scoreShown = 0; UI.money = 0; UI.blind = null;
  let scoreTween = 0, moneyTween = 0;
  const EMPTY = new Set();

  UI.sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms / UI.speed)));

  /* ------------------------------ 初始化 ------------------------------ */
  UI.init = function () {
    stage = $('#stage');
    shakeEl = $('#shake');
    cardsLayer = $('#cards');
    fxLayer = $('#fx');
    modalLayer = $('#modal');
    tipEl = $('#tooltip');
    toastEl = $('#toast');
    flashEl = $('#flash');
    buildGame();
    UI.fit();
    window.addEventListener('resize', UI.fit);

    tipEl.addEventListener('pointerenter', () => clearTimeout(UI.tip.timer));
    tipEl.addEventListener('pointerleave', () => UI.tip.hide());

    // 带 data-tip 的普通元素
    stage.addEventListener('mouseover', (e) => {
      const t = e.target.closest && e.target.closest('[data-tip]');
      if (t) UI.tip.show(t, t.dataset.tip);
    });
    stage.addEventListener('mouseout', (e) => {
      const t = e.target.closest && e.target.closest('[data-tip]');
      if (t) UI.tip.later();
    });
    // 模态框：点击背景关闭
    modalLayer.addEventListener('pointerdown', (e) => {
      if (e.target === modalLayer) UI.closeModal();
    });
    requestAnimationFrame(flameLoop);
  };

  UI.fit = function () {
    const s = Math.min(window.innerWidth / W, window.innerHeight / H);
    scale = s;
    stage.style.transform = `translate(${((window.innerWidth - W * s) / 2).toFixed(2)}px,${((window.innerHeight - H * s) / 2).toFixed(2)}px) scale(${s.toFixed(5)})`;
    if (B.fx) B.fx.resize();
    if (B.bg) B.bg.resize();
  };
  UI.getScale = () => scale;

  /** 元素在舞台坐标系中的矩形 */
  UI.rect = function (el) {
    const r = el.getBoundingClientRect(), sr = stage.getBoundingClientRect();
    const x = (r.left - sr.left) / scale, y = (r.top - sr.top) / scale;
    const w = r.width / scale, hh = r.height / scale;
    return { x, y, w, h: hh, cx: x + w / 2, cy: y + hh / 2 };
  };
  function centerOf(el) {
    if (el._pos) return { x: el._pos.x + CW / 2, y: el._pos.y + CH / 2 };
    const r = UI.rect(el);
    return { x: r.cx, y: r.cy };
  }
  UI.centerOf = centerOf;

  function buildGame() {
    $('#game').innerHTML = `
      <aside id="left" class="panel">
        <div class="blind-banner" id="bb"><div class="bb-name" id="bb-name"></div><div class="bb-desc" id="bb-desc"></div></div>
        <div class="pl-row"><div class="pl-lbl">至少得分</div><div class="pl-big num" id="pl-target">0</div></div>
        <div class="pl-row"><div class="pl-lbl">回合得分</div><div class="pl-big num" id="pl-score">0</div></div>
        <div class="pl-bar"><i id="pl-bar"></i><b id="pl-pct"></b></div>
        <div class="pl-row two">
          <div class="pl-stat"><div class="pl-lbl">出牌</div><div class="pl-mid num" id="pl-hands">0</div></div>
          <div class="pl-stat"><div class="pl-lbl">弃牌</div><div class="pl-mid num" id="pl-discards">0</div></div>
        </div>
        <div class="pl-row"><div class="pl-money"><span class="pl-coin">$</span><span class="num" id="pl-money">0</span></div></div>
        <div class="pl-row two pl-foot"><div>底注 <b id="pl-ante">1</b> / 8</div><div>回合 <b id="pl-round">1</b></div></div>
        <div class="pl-vouchers" id="pl-vouchers"></div>
      </aside>
      <section id="center">
        <div id="tray"></div>
        <div id="scorebox" class="hidden">
          <div class="sb-name"><span class="sb-hand"></span><span class="sb-lvl"></span></div>
          <div class="sb-calc">
            <div class="sb-box sb-chips"><span class="num"></span></div>
            <div class="sb-x">×</div>
            <div class="sb-box sb-mult"><span class="num"></span></div>
            <div class="sb-box sb-total"><span class="num"></span></div>
          </div>
        </div>
        <div id="preview"></div>
        <div id="controls">
          <button class="btn play" id="btn-play" data-act="play">出牌</button>
          <div class="sortbox"><span>排序</span><button class="btn sm" data-act="sort" data-sort="rank">点数</button><button class="btn sm" data-act="sort" data-sort="suit">花色</button></div>
          <button class="btn discard" id="btn-discard" data-act="discard">弃牌</button>
        </div>
        <div id="deckpile" data-act="deck"><div class="dp-card"></div><div class="dp-count num" id="dp-count">52</div><div class="dp-lbl">牌组</div></div>
        <div id="banner"></div>
        <div id="stamp"></div>
        <div id="center-overlay"></div>
      </section>
      <aside id="right" class="panel">
        <div class="rp-title">牌型</div>
        <div id="hand-list"></div>
        <div class="rp-btns">
          <button class="btn sm" data-act="info">对局信息</button>
          <button class="btn sm" data-act="options">选项</button>
          <button class="btn sm" data-act="help">玩法</button>
        </div>
      </aside>`;
    trayEl = $('#tray');
    elTarget = $('#pl-target'); elScore = $('#pl-score'); elBar = $('#pl-bar'); elPct = $('#pl-pct');
    elHands = $('#pl-hands'); elDiscards = $('#pl-discards'); elMoney = $('#pl-money'); elAnte = $('#pl-ante');
    elRound = $('#pl-round'); elVouchers = $('#pl-vouchers'); elBbName = $('#bb-name'); elBbDesc = $('#bb-desc'); elBb = $('#bb');
    elDeckCount = $('#dp-count');
    sb = $('#scorebox'); sbHand = $('.sb-hand', sb); sbLvl = $('.sb-lvl', sb);
    sbChipsBox = $('.sb-chips', sb); sbMultBox = $('.sb-mult', sb);
    sbChips = $('.sb-chips span', sb); sbMult = $('.sb-mult span', sb); sbTotal = $('.sb-total span', sb);
  }

  /* ------------------------------ 卡牌外观 ------------------------------ */
  const PIPS = {
    2: [[50, 0], [50, 100, 1]],
    3: [[50, 0], [50, 50], [50, 100, 1]],
    4: [[0, 0], [100, 0], [0, 100, 1], [100, 100, 1]],
    5: [[0, 0], [100, 0], [50, 50], [0, 100, 1], [100, 100, 1]],
    6: [[0, 0], [100, 0], [0, 50], [100, 50], [0, 100, 1], [100, 100, 1]],
    7: [[0, 0], [100, 0], [50, 25], [0, 50], [100, 50], [0, 100, 1], [100, 100, 1]],
    8: [[0, 0], [100, 0], [50, 25], [0, 50], [100, 50], [50, 75, 1], [0, 100, 1], [100, 100, 1]],
    9: [[0, 0], [100, 0], [0, 33.3], [100, 33.3], [50, 50], [0, 66.6], [100, 66.6], [0, 100, 1], [100, 100, 1]],
    10: [[0, 0], [100, 0], [50, 16.6], [0, 33.3], [100, 33.3], [0, 66.6], [100, 66.6], [50, 83.3, 1], [0, 100, 1], [100, 100, 1]],
  };
  const COURT_ICON = { 11: '🗡️', 12: '👸', 13: '👑' };

  function faceClasses(card) {
    const cls = ['suit-' + D.SUIT_INFO[card.suit].color];
    if (card.enhancement) cls.push('enh-' + card.enhancement);
    if (card.edition) cls.push('ed-' + card.edition);
    return cls.join(' ');
  }
  function cardFaceHTML(card) {
    const enh = card.enhancement;
    const stone = enh === 'stone', wild = enh === 'wild';
    const si = D.SUIT_INFO[card.suit];
    const r = D.rankName(card.rank);
    const pip = wild ? '★' : si.sym;
    let center;
    if (stone) center = '<div class="pc-stone">🪨</div>';
    else if (wild) center = `<div class="pc-ace">${si.sym}</div>`;
    else if (card.rank === 14) center = `<div class="pc-ace">${si.sym}</div>`;
    else if (card.rank >= 11) center = `<div class="pc-court"><span class="pc-court-letter">${r}</span><span class="pc-court-icon">${COURT_ICON[card.rank]}</span></div>`;
    else {
      center = '<div class="pc-pips">' + PIPS[card.rank].map((p) =>
        `<i class="pc-pip${p[2] ? ' flip' : ''}" style="left:${p[0]}%;top:${p[1]}%">${si.sym}</i>`).join('') + '</div>';
    }
    const corner = stone ? '' :
      `<div class="pc-corner tl"><b>${r}</b><i>${pip}</i></div><div class="pc-corner br"><b>${r}</b><i>${pip}</i></div>`;
    const badge = enh ? `<div class="pc-badge">${D.ENHANCEMENTS[enh].short}</div>` : '';
    return corner + center + badge + '<div class="pc-foil"></div><div class="pc-shine"></div><div class="pc-debuff"></div>';
  }

  function jokerFace(j) {
    const d = D.JOKERS[j.id];
    const hs = hash(d.id);
    const h1 = hs % 360, h2 = (h1 + 35 + ((hs >> 4) % 90)) % 360;
    const rar = D.RARITY_INFO[d.rarity];
    return `
      <div class="jk-bg" style="background:linear-gradient(155deg,hsl(${h1} 62% 47%),hsl(${h2} 68% 19%))"></div>
      <div class="jk-halo"></div>
      <div class="jk-emoji">${d.emoji}</div>
      <div class="jk-rar" style="--rar:${rar.color}"></div>
      <div class="jk-name">${d.name}</div>
      <div class="pc-foil"></div><div class="pc-shine"></div>`;
  }
  function consDef(inst) {
    return inst.kind === 'tarot' ? D.TAROTS[inst.id] : inst.kind === 'planet' ? D.PLANETS[inst.id] : D.VOUCHERS[inst.id];
  }
  const KIND_NAME = { tarot: '塔罗牌', planet: '星球牌', voucher: '优惠券' };
  function consFace(inst) {
    const d = consDef(inst);
    return `
      <div class="cs-bg cs-${inst.kind}"></div>
      <div class="cs-kind">${KIND_NAME[inst.kind]}</div>
      <div class="cs-emoji">${d.emoji}</div>
      <div class="cs-name">${d.name}</div>
      <div class="pc-shine"></div>`;
  }

  function skeleton(kind) {
    const el = h('div', 'pcard ' + kind);
    el.innerHTML = '<div class="pcard-tilt"><div class="pcard-inner"><div class="pcard-face"></div><div class="pcard-back"></div></div></div><div class="pc-price"></div>';
    bind(el);
    cardsLayer.appendChild(el);
    return el;
  }

  UI.cardEl = function (card) {
    let el = cardEls.get(card.uid);
    if (!el) {
      el = skeleton('card');
      el.dataset.uid = card.uid; el.dataset.kind = 'card';
      el._card = card; el._new = true;
      cardEls.set(card.uid, el);
    }
    syncCard(el, card);
    return el;
  };
  function syncCard(el, card) {
    const s = st();
    const deb = !!(s && E.isDebuffed(s, card));
    const sig = [card.suit, card.rank, card.enhancement, card.edition, card.faceDown ? 1 : 0, deb ? 1 : 0].join('|');
    if (el._sig === sig) return;
    el._sig = sig;
    const face = el.querySelector('.pcard-face');
    face.className = 'pcard-face ' + faceClasses(card);
    face.innerHTML = cardFaceHTML(card);
    if (!el._dealing) el.classList.toggle('facedown', !!card.faceDown);
    el.classList.toggle('debuffed', deb);
  }

  UI.itemEl = function (inst) {
    let el = itemEls.get(inst.uid);
    if (!el) {
      const kind = inst.kind || 'joker';
      el = skeleton(kind === 'joker' ? 'joker' : 'cons');
      el.dataset.uid = inst.uid; el.dataset.kind = kind;
      el._inst = inst; el._new = true;
      itemEls.set(inst.uid, el);
    }
    return el;
  };
  function syncItem(el, inst) {
    const kind = inst.kind || 'joker';
    const sig = kind + '|' + inst.id + '|' + (inst.edition || '');
    if (el._sig !== sig) {
      el._sig = sig;
      const face = el.querySelector('.pcard-face');
      if (kind === 'joker') {
        face.className = 'pcard-face jk rar-' + D.JOKERS[inst.id].rarity + (inst.edition ? ' ed-' + inst.edition : '');
        face.innerHTML = jokerFace(inst);
      } else {
        face.className = 'pcard-face cs';
        face.innerHTML = consFace(inst);
      }
    }
    UI.setPrice(el, el._where === 'shop' ? inst.cost : null);
  }
  UI.syncItem = syncItem;
  UI.cardFaceHTML = cardFaceHTML;
  UI.faceClasses = faceClasses;
  UI.jokerFaceHTML = jokerFace;
  UI.jokerFaceClass = (j) => 'jk rar-' + D.JOKERS[j.id].rarity + (j.edition ? ' ed-' + j.edition : '');
  UI.consDef = consDef;

  UI.setPrice = function (el, price) {
    const p = el.querySelector('.pc-price');
    if (price == null) { p.style.display = 'none'; return; }
    p.style.display = '';
    p.innerHTML = '<span>$' + price + '</span>';
    p.classList.toggle('cant', !!st() && st().money < price);
  };
  UI.refreshPrices = function () {
    itemEls.forEach((el) => {
      if (el._where === 'shop' && el._inst) UI.setPrice(el, el._inst.cost);
    });
  };

  UI.removeEl = function (el) {
    if (!el) return;
    el.remove();
    if (el._card) cardEls.delete(el._card.uid);
    else if (el._inst) itemEls.delete(el._inst.uid);
  };
  UI.clearCards = function () {
    cardEls.forEach((el) => el.remove());
    cardEls.clear();
  };
  UI.clearItems = function (where) {
    Array.from(itemEls.entries()).forEach(([uid, el]) => {
      if (!where || el._where === where) { el.remove(); itemEls.delete(uid); }
    });
  };

  /* ------------------------------ 摆放 ------------------------------ */
  UI.place = function (el, p, dur) {
    el._pos = p;
    if (dur != null) el.style.transitionDuration = (dur / UI.speed).toFixed(0) + 'ms';
    el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) rotate(${(p.rot || 0).toFixed(2)}deg) scale(${p.scale || 1})`;
    if (p.z != null) el.style.zIndex = p.z;
  };
  UI.placeNow = function (el, p) {
    el.classList.add('notrans');
    UI.place(el, p);
    void el.offsetWidth;
    el.classList.remove('notrans');
  };
  /** 新元素出现：从缩小的状态弹出来 */
  function appear(el, p, dur) {
    if (!el._new) return false;
    el._new = false;
    UI.placeNow(el, Object.assign({}, p, { scale: 0.2, rot: -12 }));
    requestAnimationFrame(() => requestAnimationFrame(() => {
      UI.place(el, p, dur || 320);
      if (A().ready) A().sfx.card();
    }));
    return true;
  }

  UI.handSlot = function (i, n, selected) {
    const hd = L.hand;
    const gap = n > 1 ? Math.min(108, (hd.maxW - CW) / (n - 1)) : 0;
    const total = gap * (n - 1) + CW;
    const d = i - (n - 1) / 2;
    return {
      x: hd.cx - total / 2 + i * gap,
      y: hd.y + (selected ? -38 : d * d * 0.85),
      rot: selected ? 0 : d * 1.1,
      scale: 1,
      z: 10 + i + (selected ? 40 : 0),
    };
  };
  UI.playSlot = function (i, n) {
    const p = L.play;
    const total = p.gap * (n - 1) + CW * p.scale;
    return { x: p.cx - total / 2 + i * p.gap, y: p.y, rot: 0, scale: p.scale, z: 100 + i };
  };
  UI.traySlots = function () {
    const s = st();
    const nJ = Math.max(5, s ? s.mods.jokerSlots : 5);
    const nC = Math.max(2, s ? s.mods.consumableSlots : 2);
    const gap = Math.min(108, (L.tray.x2 - L.tray.x - CW) / (nJ + nC - 1));
    const jokers = [], cons = [];
    for (let i = 0; i < nJ; i++) jokers.push({ x: L.tray.x + i * gap, y: L.tray.y });
    for (let i = 0; i < nC; i++) cons.push({ x: L.tray.x2 - CW - (nC - 1 - i) * gap, y: L.tray.y });
    return { jokers, cons, gap };
  };
  UI.shopSlots = function (n) {
    const sp = L.shop;
    const total = sp.gap * (n - 1) + CW;
    const out = [];
    for (let i = 0; i < n; i++) out.push({ x: sp.cx - total / 2 + i * sp.gap, y: sp.y, rot: 0, scale: 1, z: 60 + i });
    return out;
  };

  UI.layoutHand = function (skip, dur) {
    const s = st();
    if (!s) return;
    const hand = s.hand, n = hand.length;
    const skipSet = skip || EMPTY;
    const selected = sel();
    hand.forEach((c, i) => {
      const el = UI.cardEl(c);
      el._zone = 'hand';
      const isSel = selected.has(c.uid);
      el.classList.toggle('selected', isSel);
      if (skipSet.has(c.uid) || el.classList.contains('dragging')) return;
      UI.place(el, UI.handSlot(i, n, isSel), dur == null ? 240 : dur);
    });
  };

  UI.layoutTray = function (dur, skipUid) {
    const s = st();
    if (!s) return;
    const slots = UI.traySlots();
    trayEl.innerHTML = slots.jokers.map((p) => `<div class="slot" style="left:${p.x}px;top:${p.y}px"></div>`).join('')
      + slots.cons.map((p) => `<div class="slot cons" style="left:${p.x}px;top:${p.y}px"></div>`).join('');
    s.jokers.forEach((j, i) => {
      const el = UI.itemEl(j);
      el._where = 'tray'; el._zone = 'tray-joker';
      syncItem(el, j);
      if (skipUid === j.uid) return;
      const p = { x: slots.jokers[i].x, y: slots.jokers[i].y, rot: 0, scale: 1, z: 20 + i };
      if (!appear(el, p, dur)) UI.place(el, p, dur);
    });
    s.consumables.forEach((c, i) => {
      const el = UI.itemEl(c);
      el._where = 'tray'; el._zone = 'tray-cons';
      syncItem(el, c);
      const p = { x: slots.cons[i].x, y: slots.cons[i].y, rot: 0, scale: 1, z: 20 + i };
      if (!appear(el, p, dur)) UI.place(el, p, dur);
    });
  };

  /** 发牌：从牌堆飞到手牌并翻面 */
  UI.deal = function (cards) {
    if (!cards || !cards.length) return Promise.resolve();
    const s = st();
    const skip = new Set(cards.map((c) => c.uid));
    UI.layoutHand(skip);
    cards.forEach((c, i) => {
      const el = UI.cardEl(c);
      el._zone = 'hand';
      el._dealing = true;
      el.classList.add('facedown', 'notrans');
      UI.place(el, { x: L.deck.x, y: L.deck.y, rot: -14, scale: 0.86, z: 300 + i });
      void el.offsetWidth;
      setTimeout(() => {
        const idx = s.hand.findIndex((x) => x.uid === c.uid);
        if (idx < 0 || !el.isConnected) { el._dealing = false; return; }
        el.classList.remove('notrans');
        UI.place(el, UI.handSlot(idx, s.hand.length, false), 300);
        if (A().ready) A().sfx.card();
        setTimeout(() => {
          el._dealing = false;
          if (!c.faceDown) el.classList.remove('facedown');
        }, 130 / UI.speed);
      }, (i * 72) / UI.speed);
    });
    return UI.sleep(cards.length * 72 + 400);
  };

  /* ------------------------------ 左侧面板 ------------------------------ */
  function setText(el, text, bump) {
    if (el.textContent === String(text)) return;
    el.textContent = text;
    if (bump) {
      el.classList.remove('bump');
      void el.offsetWidth;
      el.classList.add('bump');
    }
  }
  UI.setBlind = function (info) {
    UI.blind = info;
    if (!info) return;
    elBbName.textContent = (info.emoji ? info.emoji + ' ' : '') + info.name;
    elBbDesc.innerHTML = esc(info.desc || '').replace(/\n/g, '<br>') + (info.disabled ? '<br><em>（希科：Boss 效果已失效）</em>' : '');
    elBb.style.setProperty('--b1', info.palette[1]);
    elBb.style.setProperty('--b2', info.palette[2]);
    elBb.className = 'blind-banner' + (info.boss ? ' boss' : info.index === 1 ? ' big' : ' small');
  };
  UI.setLeft = function () {
    const s = st();
    if (!s) return;
    setText(elTarget, fmt(UI.blind ? UI.blind.target : s.target), true);
    setText(elHands, s.handsLeft, true);
    setText(elDiscards, s.discardsLeft, true);
    setText(elAnte, s.ante, true);
    setText(elRound, s.round, true);
    elHands.classList.toggle('zero', s.handsLeft <= 0);
    elDiscards.classList.toggle('zero', s.discardsLeft <= 0);
    setText(elDeckCount, s.phase === 'blind' ? s.drawPile.length : s.deck.length, true);
  };
  UI.setScore = function (v, animate) {
    const target = UI.blind ? UI.blind.target : 1;
    const apply = (x) => {
      UI.scoreShown = x;
      setText(elScore, fmt(x), false);
      const k = clamp(x / target, 0, 1);
      elBar.style.width = (k * 100).toFixed(1) + '%';
      elPct.textContent = Math.floor(k * 100) + '%';
      elBar.parentNode.classList.toggle('full', k >= 1);
    };
    if (scoreTween) cancelAnimationFrame(scoreTween);
    if (!animate) { apply(v); return Promise.resolve(); }
    const from = UI.scoreShown, t0 = performance.now(), dur = 560 / UI.speed;
    return new Promise((res) => {
      const step = (now) => {
        const k = clamp((now - t0) / dur, 0, 1);
        apply(from + (v - from) * (1 - Math.pow(1 - k, 3)));
        if (k < 1) scoreTween = requestAnimationFrame(step);
        else { scoreTween = 0; res(); }
      };
      scoreTween = requestAnimationFrame(step);
    });
  };
  UI.setMoney = function (v, animate) {
    const apply = (x) => { UI.money = x; setText(elMoney, fmt(x), false); };
    if (moneyTween) cancelAnimationFrame(moneyTween);
    UI.refreshPrices();
    if (!animate) { apply(v); return Promise.resolve(); }
    const from = UI.money, t0 = performance.now(), dur = 420 / UI.speed;
    return new Promise((res) => {
      const step = (now) => {
        const k = clamp((now - t0) / dur, 0, 1);
        apply(from + (v - from) * (1 - Math.pow(1 - k, 2)));
        if (k < 1) moneyTween = requestAnimationFrame(step);
        else { moneyTween = 0; UI.refreshPrices(); res(); }
      };
      moneyTween = requestAnimationFrame(step);
    });
  };
  UI.syncMoney = function (animate) {
    const s = st();
    if (s) UI.setMoney(s.money, animate);
  };
  UI.addMoney = function (n) { UI.setMoney(UI.money + n, true); };
  UI.moneyEl = () => elMoney;
  UI.bumpMoney = function () {
    const box = elMoney.parentNode;
    box.classList.remove('gain');
    void box.offsetWidth;
    box.classList.add('gain');
  };
  UI.renderVouchers = function () {
    const s = st();
    if (!s) return;
    elVouchers.innerHTML = s.vouchers.map((id) => {
      const v = D.VOUCHERS[id];
      return `<span class="vc" data-tip="<div class='tt-title voucher'>${v.emoji} ${v.name}</div><div class='tt-desc'>${esc(v.desc())}</div>">${v.emoji}</span>`;
    }).join('');
  };

  /* ------------------------------ 右侧面板 ------------------------------ */
  UI.renderHands = function () {
    const s = st();
    if (!s) return;
    const html = D.HAND_ORDER.map((id) => {
      const d = D.HANDS[id];
      const stt = E.handStats(s, id);
      const played = (s.playedRun[id] || 0) > 0;
      const tip = `<div class='tt-title'>${d.name}</div><div class='tt-desc'>示例：${d.example}<br>每升 1 级：+${d.lvlChips} 筹码，+${d.lvlMult} 倍率<br>已打出 ${s.playedRun[id] || 0} 次</div>`;
      return `<div class="hr${played ? ' played' : ''}" data-hand="${id}" data-tip="${esc(tip)}">`
        + `<span class="hr-name">${d.name}</span><span class="hr-lvl">Lv.${stt.level}</span>`
        + `<span class="hr-c num">${stt.chips}</span><span class="hr-x">×</span><span class="hr-m num">${stt.mult}</span></div>`;
    }).join('');
    $('#hand-list').innerHTML = html;
  };
  UI.setActiveHand = function (type) {
    $$('#hand-list .hr').forEach((r) => r.classList.toggle('active', r.dataset.hand === type));
  };

  /* ------------------------------ 计分框 ------------------------------ */
  UI.showScoreBox = function (s) {
    sb.classList.remove('hidden', 'total');
    sbHand.textContent = s.name;
    sbLvl.textContent = 'Lv.' + s.level;
    UI.setChips(s.chips);
    UI.setMult(s.mult);
  };
  UI.setChips = function (v) { sbChips.textContent = fmt(v); };
  UI.setMult = function (v) {
    sbMult.textContent = fmt(v);
    sbMultBox.classList.toggle('hot', v >= 8);
    sbMultBox.classList.toggle('blazing', v >= 40);
  };
  UI.showTotal = function (v) {
    sbTotal.textContent = fmt(v);
    sb.classList.add('total');
  };
  UI.hideScoreBox = function () { sb.classList.add('hidden'); };
  UI.multBox = () => sbMultBox;
  UI.chipsBox = () => sbChipsBox;
  UI.scoreBox = () => sb;

  function flameLoop() {
    if (B.fx && !sb.classList.contains('hidden') && !sb.classList.contains('total') && sbMultBox.classList.contains('hot')) {
      const p = B.fx.vp(sbMultBox);
      const hot = sbMultBox.classList.contains('blazing');
      const n = hot ? 3 : 2;
      for (let i = 0; i < n; i++) B.fx.flame(p.x, p.y - p.h * 0.35, p.w * 0.8, hot);
    }
    requestAnimationFrame(flameLoop);
  }

  /* ------------------------------ 提示框 ------------------------------ */
  const tip = (UI.tip = { el: null, anchor: null, timer: 0 });
  tip.show = function (anchor, html) {
    if (!html) return;
    clearTimeout(tip.timer);
    tip.anchor = anchor;
    tipEl.innerHTML = html;
    tipEl.classList.add('show');
    const r = UI.rect(anchor);
    const tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
    let x = r.cx - tw / 2, y = r.y + r.h + 14;
    if (y + th > H - 8) y = r.y - th - 14;
    if (y < 8) y = 8;
    x = clamp(x, 8, W - tw - 8);
    tipEl.style.transform = `translate(${x.toFixed(0)}px,${y.toFixed(0)}px)`;
  };
  tip.hide = function () { clearTimeout(tip.timer); tip.anchor = null; tipEl.classList.remove('show'); };
  tip.later = function () { clearTimeout(tip.timer); tip.timer = setTimeout(tip.hide, 170); };
  UI.hideTip = () => tip.hide();

  function nl(s) { return esc(s).replace(/\n/g, '<br>'); }

  function tipCard(card) {
    const s = st();
    if (card.faceDown) return '<div class="tt-title">？？？</div><div class="tt-desc">这张牌反面朝上</div>';
    const parts = [];
    if (card.enhancement) {
      const e = D.ENHANCEMENTS[card.enhancement];
      parts.push(`<b class="tt-enh">${e.name}</b>\n${e.desc}`);
    }
    if (card.edition) {
      const e = D.EDITIONS[card.edition];
      parts.push(`<b class="tt-ed">${e.name}</b>\n${e.desc}`);
    }
    if (E.isDebuffed(s, card)) parts.push('<b class="tt-debuff">无效</b>\n这张牌不计分，也没有效果');
    return `<div class="tt-title">${D.cardName(card)}</div><div class="tt-desc">${parts.length ? nl(parts.join('\n')) : '基础筹码 ' + D.rankChips(card)}</div>`;
  }
  function tipJoker(j, shop) {
    const s = st();
    const d = D.JOKERS[j.id];
    const rar = D.RARITY_INFO[d.rarity];
    let html = `<div class="tt-title" style="color:${rar.color}">${d.emoji} ${d.name}<span class="tt-rar" style="background:${rar.color}">${rar.name}</span></div>`;
    if (d.id === 'j_blueprint' || d.id === 'j_brainstorm') {
      const i = s.jokers.findIndex((x) => x.uid === j.uid);
      const r = E.resolveJoker(s, i);
      html += `<div class="tt-line">当前复制：${r ? D.JOKERS[r.inst.id].emoji + ' ' + D.JOKERS[r.inst.id].name : '（无）'}</div>`;
    }
    if (j.edition) html += `<div class="tt-line tt-ed">${D.EDITIONS[j.edition].name}：${D.EDITIONS[j.edition].desc}</div>`;
    html += `<div class="tt-desc">${nl(d.desc(j, s))}</div>`;
    if (shop) html += `<div class="tt-actions"><button class="btn sm buy" data-act="buy" data-kind="joker" data-uid="${j.uid}">购买 $${j.cost}</button></div>`;
    else html += `<div class="tt-actions"><button class="btn sm sell" data-act="sell" data-uid="${j.uid}">出售 $${D.sellValue(j)}</button></div>`;
    return html;
  }
  function tipCons(inst, shop) {
    const s = st();
    const d = consDef(inst);
    let html = `<div class="tt-title ${inst.kind}">${d.emoji} ${d.name}<span class="tt-rar">${KIND_NAME[inst.kind]}</span></div>`;
    html += `<div class="tt-desc">${nl(d.desc(s))}</div>`;
    if (shop) {
      html += `<div class="tt-actions"><button class="btn sm buy" data-act="buy" data-kind="${inst.kind === 'voucher' ? 'voucher' : 'consumable'}" data-uid="${inst.uid}">购买 $${inst.cost}</button></div>`;
    } else if (inst.kind !== 'voucher') {
      const need = d.needs;
      if (need) html += '<div class="tt-hint">先选中手牌，再点「使用」</div>';
      html += `<div class="tt-actions"><button class="btn sm use" data-act="use" data-uid="${inst.uid}">使用</button></div>`;
    }
    return html;
  }
  function tipFor(el) {
    if (el._card) return tipCard(el._card);
    if (el._inst) return el.dataset.kind === 'joker' ? tipJoker(el._inst, el._where === 'shop') : tipCons(el._inst, el._where === 'shop');
    return null;
  }
  UI.tipFor = tipFor;

  /* ------------------------------ 飘字 / 弹跳 / 震屏 ------------------------------ */
  UI.float = function (x, y, text, cls, o) {
    o = o || {};
    const f = h('div', 'ft ' + (cls || ''), text);
    f.style.left = x.toFixed(0) + 'px';
    f.style.top = y.toFixed(0) + 'px';
    const dur = (o.dur || 820) / UI.speed;
    f.style.animationDuration = dur.toFixed(0) + 'ms';
    f.style.setProperty('--dx', (o.dx || 0) + 'px');
    f.style.setProperty('--rot', (o.rot || 0) + 'deg');
    fxLayer.appendChild(f);
    setTimeout(() => f.remove(), dur + 60);
  };
  UI.floatAt = function (el, text, cls, o) {
    o = o || {};
    const p = centerOf(el);
    UI.float(p.x + (o.dx || 0), p.y - (o.dy == null ? 58 : o.dy), text, cls, o);
  };
  function inner(el) { return el.querySelector('.pcard-tilt') || el; }
  UI.pop = function (el, s, dur) {
    const t = inner(el);
    if (!t.animate) return;
    t.animate(
      [{ transform: 'scale(1)' }, { transform: `scale(${s || 1.2})`, offset: 0.35 }, { transform: 'scale(1)' }],
      { duration: (dur || 220) / UI.speed, easing: 'ease-out' },
    );
  };
  UI.jokerTrigger = function (el) {
    const t = inner(el);
    if (!t.animate) return;
    el.classList.add('trig');
    setTimeout(() => el.classList.remove('trig'), 320 / UI.speed);
    t.animate([
      { transform: 'scale(1) rotate(0deg)' },
      { transform: 'scale(1.28) rotate(-7deg)', offset: 0.3 },
      { transform: 'scale(0.94) rotate(5deg)', offset: 0.62 },
      { transform: 'scale(1) rotate(0deg)' },
    ], { duration: 340 / UI.speed, easing: 'ease-out' });
    const p = B.fx.vp(el);
    B.fx.burst(p.x, p.y, { n: 10, colors: ['#fff', '#ffd166', '#ff8fab'], speed: [2, 6], life: [0.25, 0.5], size: [2, 4], grav: 0.05 });
  };
  UI.cardFlash = function (el) {
    const t = inner(el);
    if (!t.animate) return;
    t.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(2.4)' }, { filter: 'brightness(1)' }], { duration: 200 / UI.speed });
  };
  UI.wobble = function (el) {
    const t = inner(el);
    if (!t.animate) return;
    t.animate([
      { transform: 'translateX(0)' }, { transform: 'translateX(-7px)' }, { transform: 'translateX(7px)' },
      { transform: 'translateX(-5px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(0)' },
    ], { duration: 300 / UI.speed });
  };
  UI.bump = function (el, s) {
    if (!el.animate) return;
    el.animate([{ transform: 'scale(1)' }, { transform: `scale(${s || 1.22})`, offset: 0.3 }, { transform: 'scale(1)' }], { duration: 230 / UI.speed, easing: 'ease-out' });
  };
  UI.shake = function (amp, ms) {
    if (!UI.shakeOn || !shakeEl.animate) return;
    const n = Math.max(4, Math.round((ms || 300) / 40));
    const frames = [];
    for (let i = 0; i <= n; i++) {
      const k = 1 - i / n;
      frames.push({ transform: `translate(${(Math.random() * 2 - 1) * amp * k}px,${(Math.random() * 2 - 1) * amp * k}px)` });
    }
    shakeEl.animate(frames, { duration: (ms || 300) / UI.speed });
  };
  UI.flash = function (color, strength) {
    flashEl.style.background = color || '#fff';
    if (!flashEl.animate) return;
    flashEl.animate([{ opacity: strength || 0.5 }, { opacity: 0 }], { duration: 420 / UI.speed, easing: 'ease-out' });
  };
  UI.toast = function (msg, kind) {
    toastEl.innerHTML = `<div class="toast ${kind || ''}">${msg}</div>`;
    const t = toastEl.firstChild;
    t.style.animationDuration = (1700 / UI.speed) + 'ms';
    setTimeout(() => { if (t.parentNode) t.remove(); }, 1700 / UI.speed + 50);
  };

  UI.banner = function (title, desc, cls) {
    const b = $('#banner');
    b.innerHTML = `<div class="bn-name">${title}</div>${desc ? `<div class="bn-desc">${nl(desc)}</div>` : ''}`;
    b.className = '';
    void b.offsetWidth;
    b.className = 'show ' + (cls || '');
    b.style.animationDuration = (1250 / UI.speed).toFixed(0) + 'ms';
    return UI.sleep(1250).then(() => { b.className = ''; });
  };
  UI.stamp = function (text, cls) {
    const s = $('#stamp');
    s.textContent = text;
    s.className = '';
    void s.offsetWidth;
    s.className = 'show ' + (cls || '');
    s.style.animationDuration = (1000 / UI.speed).toFixed(0) + 'ms';
    return UI.sleep(1000).then(() => { s.className = ''; });
  };

  /* ------------------------------ 模态框 ------------------------------ */
  UI.modal = function (html, cls) {
    UI.tip.hide();
    modalLayer.innerHTML = `<div class="modal ${cls || ''}">${html}</div>`;
    modalLayer.classList.add('show');
    return modalLayer.firstChild;
  };
  UI.closeModal = function () {
    if (!modalLayer.classList.contains('show')) return false;
    modalLayer.classList.remove('show');
    modalLayer.innerHTML = '';
    return true;
  };
  UI.modalOpen = () => modalLayer.classList.contains('show');

  /* ------------------------------ 指针交互：悬停倾斜 / 拖拽排序 / 点击 ------------------------------ */
  let drag = null;
  function tilt(e, el) {
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--ry', (px * 28).toFixed(1) + 'deg');
    el.style.setProperty('--rx', (-py * 22).toFixed(1) + 'deg');
    el.style.setProperty('--gx', ((px + 0.5) * 100).toFixed(0) + '%');
    el.style.setProperty('--gy', ((py + 0.5) * 100).toFixed(0) + '%');
  }
  function resetTilt(el) {
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
  }
  function bind(el) {
    el.addEventListener('pointerenter', () => {
      const html = tipFor(el);
      if (html) tip.show(el, html);
    });
    el.addEventListener('pointerleave', () => { resetTilt(el); tip.later(); });
    el.addEventListener('pointermove', (e) => onMove(e, el));
    el.addEventListener('pointerdown', (e) => onDown(e, el));
    el.addEventListener('pointerup', (e) => onUp(e, el));
    el.addEventListener('pointercancel', () => onCancel(el));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  function onDown(e, el) {
    if (e.button !== 0) return;
    const zone = el._zone;
    if (zone !== 'hand' && zone !== 'tray-joker') return;
    const g = B.game.G;
    if (g.busy) return;
    const s = st();
    if (!s || (zone === 'hand' && s.phase !== 'blind')) return;
    drag = { el, zone, uid: +el.dataset.uid, x0: e.clientX, y0: e.clientY, moved: false, base: el._pos };
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  }
  function onMove(e, el) {
    if (!drag || drag.el !== el) { tilt(e, el); return; }
    const dx = (e.clientX - drag.x0) / scale, dy = (e.clientY - drag.y0) / scale;
    if (!drag.moved && Math.hypot(dx, dy) < 9) return;
    if (!drag.moved) {
      drag.moved = true;
      el.classList.add('dragging');
      tip.hide();
    }
    const x = drag.base.x + dx, y = drag.base.y + dy;
    UI.place(el, { x, y, rot: 0, scale: 1.08, z: 900 }, 0);
    const s = st();
    const list = drag.zone === 'hand' ? s.hand : s.jokers;
    const n = list.length;
    const slots = drag.zone === 'hand' ? null : UI.traySlots().jokers;
    let idx = 0, best = 1e9;
    for (let i = 0; i < n; i++) {
      const cx = (slots ? slots[i].x : UI.handSlot(i, n, false).x) + CW / 2;
      const d = Math.abs(cx - (x + CW / 2));
      if (d < best) { best = d; idx = i; }
    }
    const cur = list.findIndex((c) => c.uid === drag.uid);
    if (cur >= 0 && idx !== cur) {
      const item = list.splice(cur, 1)[0];
      list.splice(idx, 0, item);
      if (drag.zone === 'hand') UI.layoutHand(new Set([drag.uid]), 180);
      else UI.layoutTray(180, drag.uid);
    }
  }
  function onUp(e, el) {
    if (!drag || drag.el !== el) return;
    const d = drag;
    drag = null;
    try { el.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    el.classList.remove('dragging');
    if (d.moved) {
      if (d.zone === 'hand') UI.layoutHand(null, 200);
      else { UI.layoutTray(200); UI.tip.hide(); }
      if (A().ready) A().sfx.card();
      return;
    }
    if (d.zone === 'hand') B.game.toggleSelect(d.uid);
  }
  function onCancel(el) {
    if (!drag || drag.el !== el) return;
    const d = drag;
    drag = null;
    el.classList.remove('dragging');
    if (d.zone === 'hand') UI.layoutHand(null, 200);
    else UI.layoutTray(200);
  }
})();
