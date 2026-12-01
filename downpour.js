/* Downpour: a recreation of the Reze rain wallpaper (Wallpaper Engine workshop 2919110188) for the background.
   Built from that wallpaper's own scene file:
   - the picture, tinted with the layer colour (0.467, 0.404, 0.545) like Wallpaper Engine does;
   - its "foliage sway" effect: the shader below is a straight port of foliagesway.frag with the wallpaper's values
     (speed 4.8, power 1.01, phase 0.2, strength 0.45, scale 0.05, ratio 0.3, direction 0.827);
   - its rain, matched to a screen recording of the real wallpaper (see the note above RAIN_VS): fresh random streaks
     every 1/25 s rather than drops that travel. (Its particle file, read literally, gave slow drifting "snow".)
   Everything runs on the GPU (WebGL2); positions are worked out from time, so nothing is simulated per frame on the CPU.
   Usage: const d = new Downpour({ canvas, image, amount }); d.start(); d.resize(w, h); d.stop(); */
(() => {
  'use strict';
  const SCENE = [2560, 1440];
  const TINT = [0.46667, 0.40392, 0.54510];
  const STREAKS = 3000; // per frame, full screen (matched against the recording: streak count and brightness)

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
    // Negative LOD bias: when the window is smaller than the picture, read from the sharper mip level, not the blurry one.
    o = vec4(texture(u_img, (tc + off) / u_k, -0.75).rgb * u_tint, 1.0);
  }`;
  // Measured from the real wallpaper on this PC (a 1-second screen recording): its rain doesn't travel. About 25 times
  // a second a completely fresh set of thin vertical streaks appears at random spots, ~5,500 across a 2560×1440 screen,
  // 10–60 px long (mostly short), 1–3 px wide, faint with a few brighter ones. That flicker is what reads as a downpour.
  const RAIN_VS = `#version 300 es
  uniform float u_time; uniform vec2 u_res; uniform vec2 u_scene;
  out vec2 v_uv; out float v_a;
  // Integer hash (sin-based hashes break down on the GPU at large inputs and stack streaks in one spot).
  uint pcg(uint v) { uint s = v * 747796405u + 2891336453u; uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
  uint seed;
  float rnd() { seed = pcg(seed); return float(seed) / 4294967295.0; }
  void main() {
    uint tick = uint(floor(u_time * 25.0));                          // a new set of streaks every 1/25 s
    seed = pcg(uint(gl_InstanceID) * 9781u + tick * 6271u + 1u);
    vec2 img = vec2(rnd(), rnd()) * u_scene;                           // anywhere on the picture (y down)
    float len = mix(24.0, 100.0, pow(rnd(), 1.5));                     // medium, a few long; no tiny specks
    float r = rnd();
    float wid = r < 0.25 ? 2.4 : 1.6;                                  // thin, with soft edges
    v_a = mix(0.06, 0.125, rnd());                                     // faint lavender, like the wallpaper
    float s = max(u_res.x / u_scene.x, u_res.y / u_scene.y);         // cover the window, like the picture
    vec2 corner = vec2((gl_VertexID & 1) == 0 ? -0.5 : 0.5, (gl_VertexID & 2) == 0 ? -0.5 : 0.5);
    vec2 px = (img - u_scene * 0.5) * s + u_res * 0.5 + corner * vec2(wid * s, len * s); // thinner than a pixel when scaled down: anti-aliasing fades it, as in the wallpaper
    v_uv = corner + 0.5;
    gl_Position = vec4(px.x / u_res.x * 2.0 - 1.0, 1.0 - px.y / u_res.y * 2.0, 0.0, 1.0);
  }`;
  const RAIN_FS = `#version 300 es
  precision mediump float;
  in vec2 v_uv; in float v_a; out vec4 o;
  void main() {
    float along = smoothstep(0.0, 0.25, v_uv.y) * smoothstep(1.0, 0.6, v_uv.y);   // soft ends, like the sprite
    float across = 1.0 - abs(v_uv.x * 2.0 - 1.0) * 0.6;
    float a = v_a * along * across;
    o = vec4(vec3(0.92, 0.9, 1.0) * a, a);
  }`;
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
      // Anti-aliased like the wallpaper (Wallpaper Engine runs it with MSAA): thin streaks stay smooth instead of jagged.
      const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: true });
      if (!gl) throw new Error('WebGL2 not available');
      this.gl = gl;
      this.bg = compile(gl, BG_VS, BG_FS); this.rain = compile(gl, RAIN_VS, RAIN_FS);
      this.imgTex = texFrom(gl, image, false); this.noiseTex = texFrom(gl, noiseCanvas(), true); this.streakTex = texFrom(gl, streakCanvas(), false);
      const iw = image.naturalWidth || image.width, ih = image.naturalHeight || image.height;
      this.isz = [iw, ih]; this.k = [iw / pow2(iw), ih / pow2(ih)];
      this.vao = gl.createVertexArray();
      this.t0 = performance.now();
    }
    // w, h in CSS pixels; drawn at the screen's real pixel count so the picture stays sharp on scaled displays.
    resize(w, h) { const d = window.devicePixelRatio || 1; this.canvas.width = Math.round(w * d); this.canvas.height = Math.round(h * d); this.last = -1; }
    frame(t) {
      const gl = this.gl, w = this.canvas.width, h = this.canvas.height;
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
      gl.uniform1f(U(this.rain, 'u_time'), t); gl.uniform2f(U(this.rain, 'u_res'), w, h); gl.uniform2f(U(this.rain, 'u_scene'), SCENE[0], SCENE[1]);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.round(STREAKS * this.amount));
    }
    start() {
      if (this.running) return; this.running = true;
      // Wallpaper Engine runs this wallpaper at 25 fps, so draw only 25 times a second (the canvas holds the
      // last frame in between). At the screen's 60+ fps the flicker sets landed unevenly and the sway looked different.
      const loop = () => {
        if (!this.running) return;
        const tick = Math.floor((performance.now() - this.t0) / 40);
        if (tick !== this.last) { this.last = tick; this.frame(tick / 25); }
        this.handle = requestAnimationFrame(loop);
      };
      this.handle = requestAnimationFrame(loop);
    }
    stop() { this.running = false; cancelAnimationFrame(this.handle); }
    destroy() { this.stop(); const ext = this.gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); }
  }
  window.Downpour = Downpour;
})();
