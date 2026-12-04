/* ==========================================================================
 *  音效与音乐：全部用 WebAudio 实时合成，不依赖任何音频文件
 * ========================================================================== */
(function () {
  'use strict';
  const B = window.B;
  const A = (B.audio = { ctx: null, ready: false, sfxVol: 0.8, musicVol: 0.5, muted: false });

  let ctx = null, master, sfxBus, musicBus, delay, delayFb, noiseBuf;
  const SCALE = [0, 2, 4, 7, 9];

  /** 第 n 个音（按五声音阶向上爬） */
  function note(n, base) {
    const k = Math.max(0, n);
    const oct = Math.floor(k / 5), deg = SCALE[k % 5];
    return (base || 523.25) * Math.pow(2, (deg + oct * 12) / 12);
  }
  function hash(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
    return Math.abs(h);
  }

  A.unlock = function () {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ctx = A.ctx = new AC();
    } catch (err) {
      return;
    }
    master = ctx.createGain();
    master.gain.value = A.muted ? 0 : 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 18; comp.ratio.value = 5;
    comp.attack.value = 0.004; comp.release.value = 0.18;
    master.connect(comp); comp.connect(ctx.destination);

    sfxBus = ctx.createGain(); sfxBus.gain.value = A.sfxVol; sfxBus.connect(master);
    musicBus = ctx.createGain(); musicBus.gain.value = A.musicVol * 0.55; musicBus.connect(master);

    // 音乐的回声
    delay = ctx.createDelay(1.0); delay.delayTime.value = 0.29;
    delayFb = ctx.createGain(); delayFb.gain.value = 0.32;
    const delayLp = ctx.createBiquadFilter(); delayLp.type = 'lowpass'; delayLp.frequency.value = 2200;
    delay.connect(delayLp); delayLp.connect(delayFb); delayFb.connect(delay);
    delayLp.connect(musicBus);

    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    A.ready = true;
    if (music.on) music.start();
  };

  A.setSfx = function (v) { A.sfxVol = v; if (sfxBus) sfxBus.gain.value = v; };
  A.setMusic = function (v) { A.musicVol = v; if (musicBus) musicBus.gain.value = v * 0.55; };
  A.setMuted = function (m) { A.muted = m; if (master) master.gain.value = m ? 0 : 0.9; };

  /* ------------------------------ 基础发声 ------------------------------ */
  function tone(o) {
    if (!A.ready) return;
    const t = ctx.currentTime + (o.when || 0);
    const dur = o.dur || 0.1;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = o.type || 'square';
    osc.frequency.setValueAtTime(o.f, t);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f2), t + dur);
    if (o.detune) osc.detune.value = o.detune;
    const a = o.attack || 0.004;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(o.vol || 0.2, t + a);
    if (o.hold) g.gain.setValueAtTime(o.vol || 0.2, t + a + o.hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = osc;
    if (o.lp) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = o.lp; f.Q.value = o.q || 0.7;
      node.connect(f); node = f;
    }
    node.connect(g);
    g.connect(o.bus || sfxBus);
    if (o.send) { const s = ctx.createGain(); s.gain.value = o.send; g.connect(s); s.connect(delay); }
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }
  function noise(o) {
    if (!A.ready) return;
    const t = ctx.currentTime + (o.when || 0);
    const dur = o.dur || 0.1;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = o.type || 'bandpass';
    f.frequency.setValueAtTime(o.f || 2000, t);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + dur);
    f.Q.value = o.q || 0.9;
    const g = ctx.createGain();
    g.gain.setValueAtTime(o.vol || 0.2, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(o.bus || sfxBus);
    src.start(t, Math.random() * 0.6);
    src.stop(t + dur + 0.05);
  }

  /* ------------------------------ 音效 ------------------------------ */
  const sfx = (A.sfx = {});
  sfx.hover = () => tone({ f: 1400, type: 'sine', dur: 0.03, vol: 0.04 });
  sfx.click = () => { tone({ f: 660, f2: 880, type: 'square', dur: 0.06, vol: 0.12, lp: 3000 }); };
  sfx.select = () => { tone({ f: 880, f2: 1320, type: 'square', dur: 0.07, vol: 0.13, lp: 4000 }); noise({ f: 5000, dur: 0.03, vol: 0.05, type: 'highpass' }); };
  sfx.deselect = () => tone({ f: 700, f2: 440, type: 'square', dur: 0.07, vol: 0.11, lp: 3000 });
  sfx.card = () => { noise({ f: 2600, f2: 1200, dur: 0.07, vol: 0.16, q: 0.6 }); tone({ f: 300, f2: 160, type: 'triangle', dur: 0.05, vol: 0.06 }); };
  sfx.flip = () => noise({ f: 3400, f2: 1800, dur: 0.06, vol: 0.13, q: 0.8 });
  sfx.play = () => { noise({ f: 900, f2: 300, dur: 0.14, vol: 0.3, type: 'lowpass' }); tone({ f: 150, f2: 55, type: 'sine', dur: 0.18, vol: 0.35 }); };
  sfx.discard = () => { noise({ f: 1800, f2: 500, dur: 0.18, vol: 0.2, q: 0.5 }); tone({ f: 260, f2: 90, type: 'triangle', dur: 0.14, vol: 0.12 }); };
  sfx.chip = (n) => { tone({ f: note(n, 587.33), type: 'triangle', dur: 0.1, vol: 0.3 }); tone({ f: note(n, 587.33) * 2, type: 'sine', dur: 0.06, vol: 0.1 }); };
  sfx.mult = (n) => { tone({ f: note(n, 392), type: 'square', dur: 0.13, vol: 0.17, lp: 2600 }); tone({ f: note(n, 392) * 1.5, type: 'sawtooth', dur: 0.1, vol: 0.06, lp: 3000 }); };
  sfx.xmult = (n) => {
    tone({ f: note(n, 523.25), f2: note(n + 2, 523.25) * 2, type: 'sawtooth', dur: 0.24, vol: 0.2, lp: 4200 });
    tone({ f: note(n + 3, 1046.5), type: 'square', dur: 0.16, vol: 0.09, lp: 5000 });
    noise({ f: 6000, dur: 0.12, vol: 0.06, type: 'highpass' });
  };
  sfx.joker = (id, n) => {
    const base = 311 + (hash(String(id)) % 6) * 36;
    tone({ f: note(n % 10, base), type: 'triangle', dur: 0.18, vol: 0.26 });
    tone({ f: note(n % 10, base) * 2, f2: note(n % 10, base) * 3, type: 'sine', dur: 0.09, vol: 0.08 });
  };
  sfx.retrigger = (n) => { tone({ f: note(n + 4, 783.99), f2: note(n + 6, 783.99), type: 'square', dur: 0.09, vol: 0.1, lp: 5000 }); };
  sfx.coin = () => { tone({ f: 987.77, type: 'square', dur: 0.07, vol: 0.13, lp: 6000 }); tone({ f: 1318.5, type: 'square', dur: 0.22, vol: 0.13, when: 0.07, lp: 6000 }); };
  sfx.tick = () => tone({ f: 1200, type: 'square', dur: 0.03, vol: 0.07, lp: 4000 });
  sfx.buy = () => { sfx.coin(); noise({ f: 3000, dur: 0.08, vol: 0.1, when: 0.02 }); tone({ f: 196, type: 'triangle', dur: 0.2, vol: 0.2 }); };
  sfx.sell = () => { tone({ f: 880, type: 'square', dur: 0.07, vol: 0.12, lp: 4000 }); tone({ f: 659.25, type: 'square', dur: 0.07, vol: 0.12, when: 0.07, lp: 4000 }); tone({ f: 440, type: 'square', dur: 0.14, vol: 0.12, when: 0.14, lp: 4000 }); };
  sfx.error = () => { tone({ f: 160, type: 'sawtooth', dur: 0.16, vol: 0.2, lp: 900 }); tone({ f: 120, type: 'square', dur: 0.16, vol: 0.12, lp: 700 }); };
  sfx.shatter = () => { noise({ f: 7000, f2: 2500, dur: 0.35, vol: 0.3, type: 'highpass', q: 0.5 }); [2093, 2637, 3136, 3951].forEach((f, i) => tone({ f, type: 'sine', dur: 0.12, vol: 0.07, when: i * 0.035 })); };
  sfx.levelup = () => { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone({ f, type: 'square', dur: 0.13, vol: 0.13, when: i * 0.07, lp: 4500 })); };
  sfx.tarot = () => { [220, 261.63, 329.63, 440].forEach((f, i) => { tone({ f, type: 'sine', dur: 0.7, vol: 0.12, when: i * 0.05, attack: 0.05 }); tone({ f: f * 2.01, type: 'triangle', dur: 0.5, vol: 0.05, when: i * 0.05 }); }); noise({ f: 1200, f2: 5000, dur: 0.5, vol: 0.05, q: 2 }); };
  sfx.reroll = () => { for (let i = 0; i < 6; i++) noise({ f: 1500 + Math.random() * 2500, dur: 0.04, vol: 0.12, when: i * 0.045 }); };
  sfx.blind = () => { tone({ f: 196, type: 'triangle', dur: 0.35, vol: 0.25 }); tone({ f: 293.66, type: 'triangle', dur: 0.35, vol: 0.2, when: 0.08 }); tone({ f: 392, type: 'square', dur: 0.3, vol: 0.1, when: 0.16, lp: 2500 }); };
  sfx.boss = () => { tone({ f: 55, f2: 41, type: 'sawtooth', dur: 1.0, vol: 0.35, lp: 500, attack: 0.02 }); tone({ f: 110, f2: 82, type: 'square', dur: 0.8, vol: 0.14, lp: 800 }); noise({ f: 300, f2: 80, dur: 0.9, vol: 0.25, type: 'lowpass' }); [220, 233.08, 311.13].forEach((f, i) => tone({ f, type: 'sawtooth', dur: 0.5, vol: 0.07, when: 0.15 + i * 0.12, lp: 1800 })); };
  sfx.boom = (big) => {
    const k = big ? 1 : 0.6;
    tone({ f: 110, f2: 36, type: 'sine', dur: 0.5, vol: 0.5 * k });
    noise({ f: 1800, f2: 200, dur: 0.45, vol: 0.28 * k, type: 'lowpass' });
    if (big) { noise({ f: 8000, dur: 0.5, vol: 0.1, type: 'highpass' }); tone({ f: 220, f2: 880, type: 'sawtooth', dur: 0.3, vol: 0.1, lp: 3000 }); }
  };
  sfx.win = () => { [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98].forEach((f, i) => { tone({ f, type: 'square', dur: 0.16, vol: 0.14, when: i * 0.08, lp: 5000 }); tone({ f: f / 2, type: 'triangle', dur: 0.2, vol: 0.14, when: i * 0.08 }); }); };
  sfx.lose = () => { [440, 415.3, 349.23, 311.13, 220].forEach((f, i) => tone({ f, type: 'sawtooth', dur: 0.4, vol: 0.14, when: i * 0.2, lp: 1400 })); tone({ f: 55, f2: 36, type: 'sine', dur: 1.4, vol: 0.4, when: 0.6 }); };
  sfx.victory = () => { [523.25, 523.25, 523.25, 659.25, 783.99, 659.25, 783.99, 1046.5].forEach((f, i) => tone({ f, type: 'square', dur: i === 7 ? 0.8 : 0.14, vol: 0.14, when: i * 0.12, lp: 5000 })); };

  /* ------------------------------ 音乐（生成式音序器） ------------------------------ */
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const MOODS = {
    title: {
      bpm: 92, swing: 0,
      chords: [
        { bass: 45, pad: [57, 60, 64, 67] },
        { bass: 41, pad: [53, 57, 60, 64] },
        { bass: 48, pad: [55, 59, 60, 64] },
        { bass: 43, pad: [55, 59, 62, 64] },
      ],
      arp: [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 3, 2, 1, 2], arpVol: 0.05, drums: 0.5, lead: 0.25,
    },
    normal: {
      bpm: 104, swing: 0,
      chords: [
        { bass: 45, pad: [57, 60, 64, 67] },
        { bass: 41, pad: [53, 57, 60, 64] },
        { bass: 48, pad: [55, 59, 60, 64] },
        { bass: 43, pad: [55, 59, 62, 64] },
      ],
      arp: [0, 2, 1, 3, 2, 1, 3, 2, 0, 2, 1, 3, 2, 3, 1, 2], arpVol: 0.05, drums: 1, lead: 0.3,
    },
    shop: {
      bpm: 88, swing: 0.12,
      chords: [
        { bass: 38, pad: [53, 57, 60, 65] },
        { bass: 43, pad: [53, 55, 59, 62] },
        { bass: 48, pad: [55, 59, 60, 64] },
        { bass: 45, pad: [55, 57, 60, 64] },
      ],
      arp: [0, 1, 2, 1, 3, 1, 2, 1, 0, 1, 2, 1, 3, 2, 1, 2], arpVol: 0.045, drums: 0.55, lead: 0.2,
    },
    boss: {
      bpm: 126, swing: 0,
      chords: [
        { bass: 45, pad: [57, 60, 64, 69] },
        { bass: 45, pad: [57, 60, 64, 69] },
        { bass: 41, pad: [53, 57, 60, 65] },
        { bass: 40, pad: [56, 59, 64, 68] },
      ],
      arp: [0, 0, 2, 0, 3, 0, 2, 0, 1, 0, 2, 0, 3, 2, 1, 0], arpVol: 0.05, drums: 1.15, lead: 0.15,
    },
  };
  const BASS_PAT = [0, -1, 0, 12, -1, 0, 7, -1, 0, -1, 0, 12, -1, 7, 12, 7];

  const music = (A.music = { on: false, mood: 'title' });
  let timer = null, nextTime = 0, step = 0, mood = MOODS.title, pendingMood = null, lastChord = null;

  function kick(t, vol) {
    tone({ f: 150, f2: 42, type: 'sine', dur: 0.22, vol: 0.5 * vol, when: t, bus: musicBus });
    noise({ f: 900, dur: 0.03, vol: 0.1 * vol, when: t, type: 'lowpass', bus: musicBus });
  }
  function snare(t, vol) {
    noise({ f: 1900, dur: 0.14, vol: 0.22 * vol, when: t, q: 0.7, bus: musicBus });
    tone({ f: 210, f2: 150, type: 'triangle', dur: 0.08, vol: 0.14 * vol, when: t, bus: musicBus });
  }
  function hat(t, vol) {
    noise({ f: 8500, dur: 0.035, vol: 0.08 * vol, when: t, type: 'highpass', bus: musicBus });
  }
  function pad(chord, t, dur) {
    chord.pad.forEach((m, i) => {
      [-7, 7].forEach((det) => {
        tone({ f: mtof(m), type: 'sawtooth', dur: dur + 0.3, vol: 0.018, when: t, attack: 0.25, hold: dur * 0.5, lp: 900 + i * 150, detune: det, bus: musicBus });
      });
    });
  }
  function pluck(f, t, vol, send) {
    tone({ f, type: 'square', dur: 0.16, vol, when: t, lp: 2600, bus: musicBus, send: send || 0 });
  }

  function scheduleStep(s, t) {
    const bar = Math.floor(s / 16);
    const i = s % 16;
    if (i === 0 && pendingMood) { mood = MOODS[pendingMood] || mood; music.mood = pendingMood; pendingMood = null; }
    if (i === 0) {
      lastChord = mood.chords[bar % mood.chords.length];
      const beat = 60 / mood.bpm;
      pad(lastChord, t, beat * 4);
    }
    if (!lastChord) return;
    const chord = lastChord;
    const sw = i % 2 === 1 ? mood.swing * (60 / mood.bpm) * 0.5 : 0;
    const tt = t + sw;
    const d = mood.drums;

    // 鼓
    if (i === 0 || i === 8 || (i === 10 && bar % 2 === 1)) kick(tt, d);
    if (i === 4 || i === 12) snare(tt, d);
    if (i % 2 === 0) hat(tt, d * (i % 4 === 2 ? 1 : 0.6));
    if (i === 15 && bar % 4 === 3) snare(tt, d * 0.5);

    // 贝斯
    const b = BASS_PAT[i];
    if (b >= 0) {
      tone({ f: mtof(chord.bass + b), type: 'triangle', dur: 0.2, vol: 0.2, when: tt, lp: 700, bus: musicBus });
    }
    // 琶音
    const a = mood.arp[i];
    pluck(mtof(chord.pad[a] + 12), tt, mood.arpVol, 0.5);
    // 稀疏的主旋律
    if (i % 2 === 0 && Math.random() < mood.lead) {
      const tones = chord.pad;
      const m = tones[Math.floor(Math.random() * tones.length)] + (Math.random() < 0.35 ? 24 : 12);
      pluck(mtof(m), tt, 0.035, 0.8);
    }
  }

  function tick() {
    if (!A.ready || ctx.state !== 'running') return;
    const spb = 60 / mood.bpm / 4;
    if (nextTime < ctx.currentTime) nextTime = ctx.currentTime + 0.05;
    while (nextTime < ctx.currentTime + 0.3) {
      scheduleStep(step, nextTime - ctx.currentTime);
      nextTime += spb;
      step++;
    }
  }

  music.start = function () {
    music.on = true;
    if (!A.ready || timer) return;
    nextTime = 0; step = 0;
    timer = setInterval(tick, 80);
  };
  music.stop = function () {
    music.on = false;
    if (timer) { clearInterval(timer); timer = null; }
  };
  music.setMood = function (m) {
    if (!MOODS[m] || m === (pendingMood || music.mood)) return;
    pendingMood = m;
  };

  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend();
    else ctx.resume();
  });
})();
