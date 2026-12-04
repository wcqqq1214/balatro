/* ==========================================================================
 *  特效：粒子（火花 / 金币 / 彩纸 / 玻璃碎片 / 余烬）与冲击波
 * ========================================================================== */
(function () {
  'use strict';
  const B = window.B;
  const FX = (B.fx = { on: true });

  let canvas, c, W = 0, H = 0, dpr = 1;
  const parts = [];
  const rings = [];
  const MAX = 900;
  const TAU = Math.PI * 2;
  const rnd = (a, b) => a + Math.random() * (b - a);

  FX.init = function () {
    canvas = document.getElementById('particles');
    c = canvas.getContext('2d');
    FX.resize();
    requestAnimationFrame(loop);
  };
  FX.resize = function () {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  /** DOM 元素中心在视口中的坐标 */
  FX.vp = function (el) {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
  };

  function add(p) {
    if (!FX.on) return;
    if (parts.length >= MAX) parts.shift();
    parts.push(p);
    return p;
  }

  FX.burst = function (x, y, o) {
    o = o || {};
    const n = o.n || 16;
    const colors = o.colors || ['#fff', '#ffd166'];
    const sp = o.speed || [2, 8];
    const life = o.life || [0.35, 0.8];
    const size = o.size || [2, 5];
    for (let i = 0; i < n; i++) {
      const a = (o.angle != null ? o.angle : 0) + (Math.random() - 0.5) * (o.spread != null ? o.spread : TAU);
      const v = rnd(sp[0], sp[1]);
      const l = rnd(life[0], life[1]);
      add({
        type: o.type || 'spark', x, y,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        life: l, max: l, size: rnd(size[0], size[1]),
        color: colors[(Math.random() * colors.length) | 0],
        grav: o.grav != null ? o.grav : 0.12, drag: o.drag != null ? o.drag : 0.96,
        rot: Math.random() * TAU, vr: rnd(-0.3, 0.3),
      });
    }
  };

  FX.confetti = function (n, x, y) {
    const colors = ['#ff4b5c', '#ffc83d', '#4ade80', '#2aa8ff', '#b46bff', '#ffffff', '#ff8fab'];
    for (let i = 0; i < (n || 120); i++) {
      const fromTop = x == null;
      const l = rnd(1.6, 3.4);
      add({
        type: 'confetti',
        x: fromTop ? rnd(0, W) : x + rnd(-40, 40),
        y: fromTop ? rnd(-H * 0.3, -10) : y,
        vx: fromTop ? rnd(-1.5, 1.5) : rnd(-9, 9),
        vy: fromTop ? rnd(2, 6) : rnd(-13, -4),
        life: l, max: l, size: rnd(6, 12),
        color: colors[(Math.random() * colors.length) | 0],
        grav: 0.22, drag: 0.985, rot: Math.random() * TAU, vr: rnd(-0.35, 0.35),
      });
    }
  };

  FX.coins = function (x, y, n, target) {
    for (let i = 0; i < n; i++) {
      const a = rnd(-Math.PI, 0);
      const v = rnd(4, 9);
      const l = rnd(0.7, 1.1);
      add({
        type: 'coin', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2,
        life: l, max: l, size: rnd(7, 10), color: '#ffc83d',
        grav: 0.3, drag: 0.97, rot: Math.random() * TAU, vr: rnd(0.25, 0.5),
        tx: target ? target.x : null, ty: target ? target.y : null, delay: i * 0.03,
      });
    }
  };

  FX.shards = function (x, y, n) {
    for (let i = 0; i < (n || 26); i++) {
      const a = Math.random() * TAU, v = rnd(3, 11);
      const l = rnd(0.6, 1.2);
      add({
        type: 'shard', x: x + rnd(-30, 30), y: y + rnd(-40, 40),
        vx: Math.cos(a) * v, vy: Math.sin(a) * v - 3,
        life: l, max: l, size: rnd(5, 13),
        color: Math.random() < 0.5 ? '#e0f7ff' : '#9fdcff',
        grav: 0.42, drag: 0.985, rot: Math.random() * TAU, vr: rnd(-0.5, 0.5),
      });
    }
  };

  /** 持续喷出的火苗余烬 */
  FX.flame = function (x, y, w, hot) {
    const colors = hot ? ['#fff3b0', '#ffc83d', '#ff7a3d', '#ff4b5c'] : ['#ffc83d', '#ff7a3d'];
    const l = rnd(0.35, 0.8);
    add({
      type: 'ember', x: x + rnd(-w / 2, w / 2), y: y + rnd(-4, 4),
      vx: rnd(-0.4, 0.4), vy: rnd(-2.6, -1.1) * (hot ? 1.3 : 1),
      life: l, max: l, size: rnd(3, hot ? 9 : 6),
      color: colors[(Math.random() * colors.length) | 0],
      grav: -0.03, drag: 0.99, rot: 0, vr: 0, wob: Math.random() * TAU,
    });
  };

  FX.ring = function (x, y, color, size, dur) {
    if (!FX.on) return;
    rings.push({ x, y, color: color || '#fff', size: size || 160, life: dur || 0.45, max: dur || 0.45 });
  };

  FX.clear = function () { parts.length = 0; rings.length = 0; };

  function draw(p) {
    const k = Math.max(0, p.life / p.max);
    switch (p.type) {
      case 'spark': {
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = k;
        c.strokeStyle = p.color;
        c.lineWidth = p.size * 0.7;
        c.lineCap = 'round';
        c.beginPath();
        c.moveTo(p.x, p.y);
        c.lineTo(p.x - p.vx * 2.2, p.y - p.vy * 2.2);
        c.stroke();
        c.fillStyle = '#fff';
        c.beginPath();
        c.arc(p.x, p.y, p.size * 0.35, 0, TAU);
        c.fill();
        break;
      }
      case 'ember': {
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = k * 0.9;
        c.fillStyle = p.color;
        c.beginPath();
        c.arc(p.x, p.y, p.size * (0.4 + 0.6 * k), 0, TAU);
        c.fill();
        break;
      }
      case 'star': {
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = k;
        c.fillStyle = p.color;
        const s = p.size * (0.5 + k);
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.rot);
        c.beginPath();
        for (let i = 0; i < 8; i++) {
          const r = i % 2 === 0 ? s : s * 0.35;
          const a = (i / 8) * TAU;
          c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        c.closePath();
        c.fill();
        c.restore();
        break;
      }
      case 'confetti': {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = Math.min(1, k * 2.5);
        c.fillStyle = p.color;
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.rot);
        c.scale(1, Math.cos(p.rot * 2.3));
        c.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
        c.restore();
        break;
      }
      case 'coin': {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = Math.min(1, k * 3);
        const sx = Math.abs(Math.cos(p.rot));
        c.save();
        c.translate(p.x, p.y);
        c.scale(Math.max(0.15, sx), 1);
        c.fillStyle = '#b7791f';
        c.beginPath(); c.arc(0, 0, p.size, 0, TAU); c.fill();
        c.fillStyle = '#ffc83d';
        c.beginPath(); c.arc(0, 0, p.size * 0.8, 0, TAU); c.fill();
        c.fillStyle = '#fff3b0';
        c.beginPath(); c.arc(-p.size * 0.2, -p.size * 0.25, p.size * 0.28, 0, TAU); c.fill();
        c.restore();
        break;
      }
      case 'shard': {
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = Math.min(1, k * 2);
        c.fillStyle = p.color;
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.rot);
        c.beginPath();
        c.moveTo(0, -p.size);
        c.lineTo(p.size * 0.7, p.size * 0.6);
        c.lineTo(-p.size * 0.6, p.size * 0.4);
        c.closePath();
        c.fill();
        c.restore();
        break;
      }
      default: break;
    }
  }

  let last = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const f = dt * 60;
    c.clearRect(0, 0, W, H);
    if (FX.on) {
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        if (p.delay > 0) { p.delay -= dt; continue; }
        p.life -= dt;
        if (p.life <= 0) { parts.splice(i, 1); continue; }
        if (p.tx != null) {
          // 飞向目标（钱袋）
          const dx = p.tx - p.x, dy = p.ty - p.y;
          const d = Math.hypot(dx, dy) || 1;
          const pull = (1 - p.life / p.max) * 1.6;
          p.vx += (dx / d) * pull * f * 1.4;
          p.vy += (dy / d) * pull * f * 1.4;
          p.vx *= Math.pow(0.9, f); p.vy *= Math.pow(0.9, f);
          if (d < 18) { parts.splice(i, 1); continue; }
        } else {
          p.vy += p.grav * f;
          p.vx *= Math.pow(p.drag, f); p.vy *= Math.pow(p.drag, f);
        }
        if (p.wob != null) { p.wob += dt * 9; p.x += Math.sin(p.wob) * 0.8 * f; }
        p.x += p.vx * f; p.y += p.vy * f;
        p.rot += p.vr * f;
        draw(p);
      }
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i];
        r.life -= dt;
        if (r.life <= 0) { rings.splice(i, 1); continue; }
        const k = 1 - r.life / r.max;
        const e = 1 - Math.pow(1 - k, 3);
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = (1 - k) * 0.9;
        c.strokeStyle = r.color;
        c.lineWidth = Math.max(1, 10 * (1 - k));
        c.beginPath();
        c.arc(r.x, r.y, r.size * e, 0, TAU);
        c.stroke();
      }
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';
    }
    requestAnimationFrame(loop);
  }
})();
