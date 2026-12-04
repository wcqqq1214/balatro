/* ==========================================================================
 *  背景：WebGL 着色器绘制的迷幻漩涡（低分辨率渲染 + 像素化放大 + 抖动）
 * ========================================================================== */
(function () {
  'use strict';
  const B = window.B;
  const BG = (B.bg = { ok: false });

  const VS = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

  const FS = `
precision mediump float;
uniform vec2 uRes;
uniform float uTime;
uniform float uSpin;
uniform float uBoost;
uniform float uFlash;
uniform vec3 uA;
uniform vec3 uB;
uniform vec3 uC;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return v;
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float r = length(uv);
  float t = uTime;
  // 漩涡：越靠近中心扭转越多
  float ang = atan(uv.y, uv.x) + uSpin + (1.15 - smoothstep(0.0, 1.2, r)) * 2.6;
  vec2 p = vec2(cos(ang), sin(ang)) * r;

  vec2 q = vec2(fbm(p * 1.6 + vec2(0.0, t * 0.07)), fbm(p * 1.6 + vec2(5.2, -t * 0.06)));
  vec2 s = vec2(fbm(p * 2.0 + 2.4 * q + vec2(1.7, 9.2) + 0.11 * t),
                fbm(p * 2.0 + 2.4 * q + vec2(8.3, 2.8) - 0.09 * t));
  float f = fbm(p * 1.4 + 3.0 * s);

  float band = sin((f * 8.0 + r * 6.0 - t * 0.22 + q.x * 4.0) * 3.14159);
  float v = smoothstep(-0.3, 0.3, band);
  float m = smoothstep(0.25, 0.85, f);

  vec3 col = mix(uA, uB, v * (0.5 + 0.5 * m));
  col = mix(col, uC, smoothstep(0.6, 0.95, v) * smoothstep(0.35, 0.8, f + q.y * 0.4));
  col += uC * (0.16 + 0.3 * uBoost) * (1.0 - smoothstep(0.0, 0.75, r));
  col *= 1.0 - 0.5 * smoothstep(0.3, 1.15, r);
  col += uC * uBoost * 0.12 * v;
  col += vec3(uFlash);

  // 有序抖动 + 色阶量化，得到复古的像素感
  float d = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
  col = floor(col * 14.0 + d) / 14.0;

  gl_FragColor = vec4(col, 1.0);
}`;

  let gl, canvas, uni = {};
  let cur = [[0.05, 0.03, 0.12], [0.3, 0.1, 0.5], [1, 0.4, 0.2]];
  let target = cur;
  let spin = 0, boost = 0, flash = 0, last = 0, time = 0;

  function hex(c) {
    const n = parseInt(c.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  function compile(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.warn('shader error', gl.getShaderInfoLog(sh));
      return null;
    }
    return sh;
  }

  BG.init = function (cv) {
    canvas = cv;
    try {
      gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    } catch (err) {
      gl = null;
    }
    if (!gl) return false;
    const vs = compile(gl.VERTEX_SHADER, VS), fs = compile(gl.FRAGMENT_SHADER, FS);
    if (!vs || !fs) return false;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    ['uRes', 'uTime', 'uSpin', 'uBoost', 'uFlash', 'uA', 'uB', 'uC'].forEach((n) => { uni[n] = gl.getUniformLocation(prog, n); });
    BG.ok = true;
    BG.resize();
    last = performance.now();
    requestAnimationFrame(loop);
    return true;
  };

  BG.resize = function () {
    if (!BG.ok) return;
    const h = 300;
    const w = Math.max(2, Math.round((h * innerWidth) / innerHeight));
    canvas.width = w; canvas.height = h;
    gl.viewport(0, 0, w, h);
    gl.uniform2f(uni.uRes, w, h);
  };

  BG.setPalette = function (pal, instant) {
    if (!pal || pal.length < 3) return;
    target = pal.map(hex);
    if (instant) cur = target.map((c) => c.slice());
    if (!BG.ok) {
      document.body.style.background = `radial-gradient(circle at 50% 45%, ${pal[2]} 0%, ${pal[1]} 28%, ${pal[0]} 78%)`;
    }
  };
  BG.boost = function (v) { boost = Math.max(boost, v); };
  BG.flash = function (v) { flash = Math.max(flash, v); };

  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt * (1 + boost * 3);
    spin += dt * (0.07 + boost * 0.9);
    boost *= Math.pow(0.06, dt);
    flash *= Math.pow(0.002, dt);
    const k = 1 - Math.pow(0.02, dt);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) cur[i][j] += (target[i][j] - cur[i][j]) * k;
    }
    gl.uniform1f(uni.uTime, time);
    gl.uniform1f(uni.uSpin, spin);
    gl.uniform1f(uni.uBoost, boost);
    gl.uniform1f(uni.uFlash, flash);
    gl.uniform3fv(uni.uA, cur[0]);
    gl.uniform3fv(uni.uB, cur[1]);
    gl.uniform3fv(uni.uC, cur[2]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    requestAnimationFrame(loop);
  }
})();
