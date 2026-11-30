/* Downpour: a recreation of the Reze rain wallpaper (Wallpaper Engine workshop 2919110188) for the background.
   Built from that wallpaper's own scene file:
   - the picture, tinted with the layer colour (0.467, 0.404, 0.545) like Wallpaper Engine does;
   - its "foliage sway" effect: the shader below is a straight port of foliagesway.frag with the wallpaper's values
     (speed 4.8, power 1.01, phase 0.2, strength 0.45, scale 0.05, ratio 0.3, direction 0.827);
   - its "Rain downpour" particles: ~20,000 additive streaks living 0.8 s, sizes 75–100, alpha 0.5–0.7 × 0.31,
     velocity x ±500, y −250…−750 (× speed 0.76), emitted around (640, 695) out to 2000 px, scaled 0.934 and
     rotated 0.085 rad. The rain sprite and its refraction pass are drawn procedurally (a soft streak).
   Everything runs on the GPU (WebGL2); positions are worked out from time, so nothing is simulated per frame on the CPU.
   Usage: const d = new Downpour({ canvas, image, amount }); d.start(); d.resize(w, h); d.stop(); */
(() => {
  'use strict';
  const SCENE = [2560, 1440];
  const TINT = [0.46667, 0.40392, 0.54510];
  const PER_SECOND = 25000 * 1.02, LIFE = 0.8;

  const BG_VS = `#version 300 es
  void main() { vec2 p = vec2((gl_VertexID & 1) == 0 ? -1.0 : 1.0, (gl_VertexID & 2) == 0 ? -1.0 : 1.0); gl_Position = vec4(p, 0.0, 1.0); }`;
  const BG_FS = `#version 300 es
  precision highp float;
  uniform sampler2D u_img, u_noise; uniform vec2 u_res, u_isz, u_k; uniform float u_time; uniform vec3 u_tint;
  out vec4 o;
  vec2 rot(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(v.x * c - v.y * s, v.x * s + v.y * c); }
  void main() {
    vec2 px = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y);
    float s = max(u_res.x / u_isz.x, u_res.y / u_isz.y);           // cover the window, like the wallpaper fills the screen
    vec2 uv = ((px - u_res * 0.5) / s + u_isz * 0.5) / u_isz;
    vec2 tc = uv * u_k;                                              // Wallpaper Engine's coords inside its power-of-two texture
    const float SPEED = 4.8, POWER = 1.01, PHASE = 0.2, STRENGTH = 0.45, SCALE = 0.05, RATIO = 0.3, DIR = 0.82743579;
    float aspect = u_isz.x / u_isz.y * RATIO;
    vec2 nzw = rot(vec2(1.0 / aspect, aspect), DIR);
    vec2 pxy = rot(tc, DIR);
    float amp = STRENGTH * STRENGTH * 0.005;
    vec3 noise = texture(u_noise, tc * SCALE).rgb;
    float phase = (noise.g * 6.2831853 + pxy.x * 10.0 + pxy.y * 5.0) * PHASE;
    vec4 sines = sin(phase + SPEED * u_time * vec4(1.0, -0.16161616, 0.0083333, -0.00019841));
    vec4 csines = sin(0.4 + phase + SPEED * u_time * vec4(-0.5, 0.041666666, -0.0013888889, 0.000024801587));
    sines = pow(abs(sines), vec4(POWER)) * sign(sines);
    csines = pow(abs(csines), vec4(POWER)) * sign(csines);
    vec2 off = vec2(nzw.x * dot(sines, vec4(amp)), nzw.y * dot(csines, vec4(amp)));
    o = vec4(texture(u_img, (tc + off) / u_k).rgb * u_tint, 1.0);
  }`;
  const RAIN_VS = `#version 300 es
  uniform float u_time; uniform vec2 u_res; uniform vec2 u_scene;
  out vec2 v_uv; out float v_a;
  float h(float n) { return fract(sin(n) * 43758.5453123); }
  void main() {
    float id = float(gl_InstanceID);
    const float LIFE = ${LIFE.toFixed(2)};
    float tt = u_time + h(id * 1.37) * LIFE;                      // each drop starts at its own moment
    float cyc = floor(tt / LIFE); float age = tt - cyc * LIFE;
    float k = id * 7.13 + cyc * 131.7;                              // new random values every life
    // Spread evenly over the scene (a little above the top so streaks fall in from off-screen).
    // (Scene y is up: spawning up to ~1700 px above the top means the screen is always evenly full.)
    vec3 p = vec3(mix(-200.0, 2760.0, h(k + 1.0)), mix(0.0, 3200.0, h(k + 2.0)), 0.0) - vec3(640.55957, 694.82513, 0.0);
    // Falling straight and fast like the wallpaper (taken literally, its numbers drift sideways and wobble like snow).
    vec3 vel = vec3(mix(-40.0, 40.0, h(k + 5.0)), -mix(1700.0, 2600.0, h(k + 6.0)), 0.0);
    float size = mix(75.0, 100.0, pow(h(k + 8.0), 30.0)) * 0.89;
    v_a = mix(0.5, 0.7, h(k + 9.0)) * 0.31;
    p += vel * age;
    p.xy *= 0.93398; size *= 0.93398;
    float ang = 0.08519; p.xy = vec2(p.x * cos(ang) - p.y * sin(ang), p.x * sin(ang) + p.y * cos(ang));
    vec2 scene = vec2(640.55957, 694.82513) + p.xy;                 // y up, like the scene
    vec2 img = vec2(scene.x, u_scene.y - scene.y);
    float s = max(u_res.x / u_scene.x, u_res.y / u_scene.y);
    vec2 corner = vec2((gl_VertexID & 1) == 0 ? -0.5 : 0.5, (gl_VertexID & 2) == 0 ? -0.5 : 0.5);
    vec2 px = (img - u_scene * 0.5) * s + u_res * 0.5 + corner * size * s;
    v_uv = corner + 0.5;
    gl_Position = vec4(px.x / u_res.x * 2.0 - 1.0, 1.0 - px.y / u_res.y * 2.0, 0.0, 1.0);
  }`;
  const RAIN_FS = `#version 300 es
  precision mediump float;
  uniform sampler2D u_streak; in vec2 v_uv; in float v_a; out vec4 o;
  void main() { float a = texture(u_streak, v_uv).r * v_a; o = vec4(vec3(0.92, 0.94, 1.0) * a, a); }`;

  function compile(gl, vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }
  function texFrom(gl, source, repeat) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return t;
  }
  // Smooth tiling noise, standing in for Wallpaper Engine's built-in util/noise texture.
  function noiseCanvas() {
    const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
    const g = c.getContext('2d'), img = g.createImageData(N, N);
    const grid = (cells, seed) => { const a = []; let x = seed; for (let i = 0; i < cells * cells; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; a.push(x / 0x7fffffff); } return a; };
    const layers = [[8, 1], [16, 2], [32, 3]].map(([cells, s]) => ({ cells, v: grid(cells, s * 7919) }));
    const val = (L, u, v) => {
      const x = u * L.cells, y = v * L.cells, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
      const at = (i, j) => L.v[((j % L.cells) * L.cells) + (i % L.cells)];
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      return (at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx) * (1 - sy) + (at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx) * sy;
    };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N, i = (y * N + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const n = val(layers[0], u + ch * 0.31, v + ch * 0.17) * 0.55 + val(layers[1], u + ch * 0.13, v) * 0.3 + val(layers[2], u, v + ch * 0.29) * 0.15;
        img.data[i + ch] = Math.round(n * 255);
      }
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0); return c;
  }
  // The rain sprite, matching the wallpaper's Rain.tex: a 128×128 square holding a 2-px white line down the
  // middle (columns 64–65) that fades in over rows 11–31 and out over rows 90–120 (this is its measured profile).
  const STREAK_FADE_IN = [6, 7, 9, 13, 17, 22, 27, 36, 46, 58, 73, 87, 102, 119, 143, 156, 180, 201, 218, 244];
  const STREAK_FADE_OUT = [239, 220, 203, 182, 171, 150, 133, 115, 107, 89, 77, 66, 55, 44, 38, 31, 24, 20, 16, 13, 10, 8, 7, 5, 4, 3, 3, 2, 1, 1];
  function streakCanvas() {
    const N = 128, c = document.createElement('canvas'); c.width = c.height = N;
    const g = c.getContext('2d'), img = g.createImageData(N, N);
    for (let y = 0; y < N; y++) {
      const a = y < 11 ? 0 : y < 31 ? STREAK_FADE_IN[y - 11] : y < 90 ? 255 : y < 120 ? STREAK_FADE_OUT[y - 90] : 0;
      for (const x of [64, 65]) { const i = (y * N + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = a; img.data[i + 3] = 255; }
    }
    g.putImageData(img, 0, 0); return c;
  }
  const pow2 = (n) => 2 ** Math.ceil(Math.log2(n));

  class Downpour {
    constructor({ canvas, image, amount = 1 }) {
      this.canvas = canvas; this.image = image; this.amount = amount; this.handle = 0; this.running = false;
      const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: false });
      if (!gl) throw new Error('WebGL2 not available');
      this.gl = gl;
      this.bg = compile(gl, BG_VS, BG_FS); this.rain = compile(gl, RAIN_VS, RAIN_FS);
      this.imgTex = texFrom(gl, image, false); this.noiseTex = texFrom(gl, noiseCanvas(), true); this.streakTex = texFrom(gl, streakCanvas(), false);
      const iw = image.naturalWidth || image.width, ih = image.naturalHeight || image.height;
      this.isz = [iw, ih]; this.k = [iw / pow2(iw), ih / pow2(ih)];
      this.vao = gl.createVertexArray();
      this.t0 = performance.now();
    }
    resize(w, h) { this.canvas.width = w; this.canvas.height = h; }
    frame() {
      const gl = this.gl, w = this.canvas.width, h = this.canvas.height, t = (performance.now() - this.t0) / 1000;
      gl.viewport(0, 0, w, h); gl.bindVertexArray(this.vao);
      gl.disable(gl.BLEND);
      gl.useProgram(this.bg);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.imgTex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.noiseTex);
      const U = (p, n) => gl.getUniformLocation(p, n);
      gl.uniform1i(U(this.bg, 'u_img'), 0); gl.uniform1i(U(this.bg, 'u_noise'), 1);
      gl.uniform2f(U(this.bg, 'u_res'), w, h); gl.uniform2f(U(this.bg, 'u_isz'), this.isz[0], this.isz[1]);
      gl.uniform2f(U(this.bg, 'u_k'), this.k[0], this.k[1]); gl.uniform1f(U(this.bg, 'u_time'), t);
      gl.uniform3f(U(this.bg, 'u_tint'), TINT[0], TINT[1], TINT[2]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); // additive, like the wallpaper's rain material
      gl.useProgram(this.rain);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.streakTex);
      gl.uniform1i(U(this.rain, 'u_streak'), 0);
      gl.uniform1f(U(this.rain, 'u_time'), t); gl.uniform2f(U(this.rain, 'u_res'), w, h); gl.uniform2f(U(this.rain, 'u_scene'), SCENE[0], SCENE[1]);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.round(PER_SECOND * LIFE * this.amount));
    }
    start() {
      if (this.running) return; this.running = true;
      const loop = () => { if (!this.running) return; this.frame(); this.handle = requestAnimationFrame(loop); };
      this.handle = requestAnimationFrame(loop);
    }
    stop() { this.running = false; cancelAnimationFrame(this.handle); }
    destroy() { this.stop(); const ext = this.gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); }
  }
  window.Downpour = Downpour;
})();
