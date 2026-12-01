/* Background + rain on the window.
   Realistic rain uses RaindropFX (MIT, github.com/SardineFish/raindrop-fx), the same engine as the
   "Raindrops" Wallpaper Engine wallpaper, with that wallpaper's settings.
   The picture behind the glass is either the built-in fog, or a picture you choose in Settings,
   which is stored privately on this device only (IndexedDB) and never uploaded anywhere.
   Rain can be turned off in Settings (localStorage "hub.rain"); it also stays off with "reduce motion". */
(() => {
  'use strict';
  const cv = document.getElementById('rain');
  const glow = document.querySelector('.glow');
  if (!cv) return;
  const still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ls = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
  let rainOn = ls('hub.rain', true) !== false;
  let fx = null; let bgUrl = null; let resizeTimer = 0;
  // Which wallpaper: 'raindrops' (drops on the window) or 'reze' (rain falling, see downpour.js). Each keeps its own picture.
  let wallpaper = ls('hub.wallpaper', 'raindrops') === 'reze' ? 'reze' : 'raindrops';
  const picKey = () => (wallpaper === 'reze' ? 'bg-reze' : 'bg');
  let cv2 = document.getElementById('rain2'); let dp = null; // a fresh canvas each start: a WebGL canvas can't be reused once its context is lost

  // ---------- picture storage (this device only) ----------
  function db() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('todo-hub', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('files');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  async function getBg() {
    try { const d = await db(); return await new Promise((res) => { const q = d.transaction('files').objectStore('files').get(picKey()); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); }
    catch { return null; }
  }
  async function putBg(blob) {
    const d = await db();
    await new Promise((res, rej) => { const tx = d.transaction('files', 'readwrite'); if (blob) tx.objectStore('files').put(blob, picKey()); else tx.objectStore('files').delete(picKey()); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  }

  // ---------- the picture behind the glass ----------
  function loadImage(src) {
    return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  }
  // Draws the picture (or the fog) to fit the screen like CSS "cover", so it never stretches.
  async function backgroundCanvas(w, h) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    const blob = await getBg();
    if (blob) {
      if (bgUrl) URL.revokeObjectURL(bgUrl);
      bgUrl = URL.createObjectURL(blob);
      try {
        const img = await loadImage(bgUrl);
        const s = Math.max(w / img.width, h / img.height);
        g.drawImage(img, (w - img.width * s) / 2, (h - img.height * s) / 2, img.width * s, img.height * s);
        return { canvas: c, custom: true };
      } catch { /* fall back to fog */ }
    }
    // Kept fairly even top to bottom: each drop shows a flipped view of the picture behind it, so a fog that
    // goes pale-to-black made every drop near the top look like a black speck.
    const lin = g.createLinearGradient(0, 0, 0, h);
    [[0, '#66765d'], [0.5, '#56664e'], [1, '#3c4936']].forEach(([o, col]) => lin.addColorStop(o, col));
    g.fillStyle = lin; g.fillRect(0, 0, w, h);
    const rad = g.createRadialGradient(w / 2, -h * 0.05, 0, w / 2, -h * 0.05, Math.max(w, h) * 0.7);
    rad.addColorStop(0, 'rgba(170,186,158,0.18)'); rad.addColorStop(1, 'rgba(170,186,158,0)');
    g.fillStyle = rad; g.fillRect(0, 0, w, h);
    return { canvas: c, custom: false };
  }

  // ---------- rain ----------
  // Exactly what the "Raindrops - Doomer" Wallpaper Engine wallpaper runs: its own engine file
  // (raindrop-wallpaper.js) with the engine's defaults. Of the wallpaper's saved settings, Wallpaper Engine only
  // ever applies the first few (a bug in the wallpaper's script stops the rest), and the only one that differs
  // from the defaults is a blur of 2. "Like the wallpaper" is exactly that.
  // Light / Medium only thin out the rain.
  const LEVELS = { light: 0.45, medium: 0.7, heavy: 1 };
  // Same pixel sizes as the wallpaper on the desktop (not scaled down to the window).
  function rainOptions() {
    const amt = LEVELS[ls('hub.rainLevel', 'heavy')] || 1;
    // Wallpaper Engine applies only the blur: the wallpaper's script then crashes on its mist colour (a text value
    // it tries to .push() onto), so the desktop keeps the engine's default mist. Setting that colour here made it pale.
    const opts = { backgroundBlurSteps: 2 };
    if (amt !== 1) { opts.dropletsPerSeconds = Math.round(500 * amt); opts.spawnInterval = [0.1 / amt, 0.1 / amt]; }
    return opts;
  }
  // Only one rain engine may ever run. Two at once (e.g. a resize while the first was still loading) both
  // draw on the same canvas and step the drops twice per frame: that's the streaky, blotchy look.
  let runId = 0;
  async function startRain() {
    stopRain();
    const id = ++runId;
    // Lets the Night theme tint each wallpaper its own way (the green Raindrops one needs its colour taken out first).
    document.documentElement.classList.toggle('wall-raindrops', wallpaper !== 'reze');
    cv.hidden = false; // measure the canvas itself (the page's scrollbar makes it a bit narrower than the window)
    const w = cv.clientWidth || window.innerWidth; const h = cv.clientHeight || window.innerHeight;
    const bg = await backgroundCanvas(w, h);
    if (id !== runId) return; // a newer start took over while this one was loading
    // Without rain (or without the engine), show the still picture behind the glass instead.
    // The Dark theme is plain near-black: no rain (it only shows up as smears on black).
    const dark = document.documentElement.classList.contains('theme-dark');
    if (wallpaper === 'reze' && rainOn && !still && !dark && typeof window.Downpour === 'function') {
      // Reze: the picture (or the fog) with its swaying effect and falling rain, on its own canvas.
      cv.hidden = true; if (cv2) { cv2.hidden = false; }
      try {
        const src = bg.custom ? await loadImage(bgUrl) : bg.canvas;
        if (id !== runId) return;
        const w2 = cv2.clientWidth || w, h2 = cv2.clientHeight || h;
        dp = new window.Downpour({ canvas: cv2, image: src, amount: LEVELS[ls('hub.rainLevel', 'heavy')] || 1 });
        dp.resize(w2, h2);
        dp.start(); glow.style.visibility = 'hidden';
      } catch { if (cv2) cv2.hidden = true; dp = null; glow.style.visibility = ''; }
      return;
    }
    if (cv2) cv2.hidden = true;
    if (!rainOn || still || dark || typeof window.RaindropFX !== 'function') {
      cv.hidden = true;
      if (bg.custom && !dark) { glow.style.background = `center / cover no-repeat url(${bg.canvas.toDataURL('image/jpeg', 0.85)})`; }
      else glow.style.background = '';
      return;
    }
    cv.hidden = false;
    cv.width = w; cv.height = h;
    try {
      // Like the wallpaper, hand the engine the picture itself; without one, the built-in fog.
      const me = new window.RaindropFX({ canvas: cv, background: bg.custom ? bgUrl : bg.canvas, ...rainOptions() });
      fx = me;
      runEngine(me);
      glow.style.visibility = 'hidden'; // the rain canvas now draws the picture itself
    } catch {
      cv.hidden = true; fx = null; glow.style.visibility = '';
    }
  }
  // start() loads assets before its loop begins, so stop() can come too early to catch it:
  // once it's going, stop it straight away if it has been replaced or paused meanwhile.
  function runEngine(me) {
    me.running = true;
    Promise.resolve(me.start()).then(() => { if (fx !== me || !me.running) { try { me.stop(); } catch { /* ignore */ } } }).catch(() => {});
  }
  function stopRain() {
    runId++;
    if (fx) { fx.running = false; try { fx.stop && fx.stop(); } catch { /* ignore */ } fx = null; }
    if (dp) { try { dp.destroy(); } catch { /* ignore */ } dp = null; if (cv2) { const fresh = cv2.cloneNode(); cv2.replaceWith(fresh); cv2 = fresh; } }
    glow.style.visibility = '';
  }

  // Resize the way the wallpaper does: same engine, new size.
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (dp) { dp.resize(cv2.clientWidth, cv2.clientHeight); return; }
      if (fx && fx.running) { const w = cv.clientWidth, h = cv.clientHeight; cv.width = w; cv.height = h; try { fx.resize(w, h); } catch { startRain(); } }
      else startRain();
    }, 250);
  });
  // Pause while the app is hidden; resume exactly one loop when it's back.
  document.addEventListener('visibilitychange', () => {
    if (dp) { if (document.hidden) dp.stop(); else dp.start(); return; }
    if (!fx) return;
    try {
      if (document.hidden) { if (fx.running) { fx.running = false; fx.stop(); } }
      else if (!fx.running) runEngine(fx);
    } catch { /* ignore */ }
  });

  // ---------- Settings ----------
  const toggle = document.getElementById('rain-toggle');
  if (toggle) {
    toggle.checked = rainOn;
    toggle.addEventListener('change', () => {
      rainOn = toggle.checked;
      try { localStorage.setItem('hub.rain', JSON.stringify(rainOn)); } catch { /* ignore */ }
      startRain();
    });
  }
  const theme = document.getElementById('theme-pick');
  // The quick switch in the sidebar drives the same setting as Settings → Look → Theme.
  const sw = document.getElementById('theme-switch');
  // Night (its own button next to it): the wallpaper and rain stay, darkened to purple-black.
  const nightBtn = document.getElementById('night-btn');
  const root = document.documentElement;
  const syncSwitch = () => {
    if (sw) sw.setAttribute('aria-checked', String(root.classList.contains('theme-dark')));
    if (nightBtn) nightBtn.setAttribute('aria-pressed', String(root.classList.contains('theme-night')));
  };
  syncSwitch();
  if (sw && theme) sw.addEventListener('click', () => {
    theme.value = root.classList.contains('theme-dark') ? 'fog' : 'dark';
    theme.dispatchEvent(new Event('change'));
  });
  if (nightBtn && theme) nightBtn.addEventListener('click', () => {
    theme.value = root.classList.contains('theme-night') ? 'fog' : 'night';
    theme.dispatchEvent(new Event('change'));
  });
  if (theme) theme.addEventListener('change', () => setTimeout(syncSwitch, 0)); // after the theme has switched
  if (theme) {
    const saved = ls('hub.theme', 'fog');
    theme.value = saved === 'dark' || saved === 'night' ? saved : 'fog';
    theme.addEventListener('change', () => {
      const v = theme.value;
      try { localStorage.setItem('hub.theme', JSON.stringify(v)); } catch { /* ignore */ }
      root.classList.toggle('theme-dark', v === 'dark');
      root.classList.toggle('theme-night', v === 'night');
      const meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.content = v === 'dark' ? '#0a0c09' : v === 'night' ? '#0c0812' : '#1d251a';
      startRain();
    });
  }
  const level = document.getElementById('rain-level');
  if (level) {
    level.value = ls('hub.rainLevel', 'heavy');
    level.addEventListener('change', () => {
      try { localStorage.setItem('hub.rainLevel', JSON.stringify(level.value)); } catch { /* ignore */ }
      startRain();
    });
  }
  const pick = document.getElementById('bg-file');
  const clear = document.getElementById('bg-clear');
  const status = document.getElementById('bg-status');
  async function showStatus() {
    const b = await getBg();
    const which = wallpaper === 'reze' ? 'Reze' : 'Raindrops';
    if (status) status.textContent = b ? `${which} wallpaper: using your picture (${Math.round(b.size / 1024)} KB), saved on this device only.` : `${which} wallpaper: using the built-in fog. Choose its picture below.`;
    if (clear) clear.hidden = !b;
  }
  if (pick) {
    pick.addEventListener('change', async () => {
      const f = pick.files && pick.files[0];
      if (!f || !/^image\//.test(f.type)) return;
      await putBg(f); pick.value = '';
      await showStatus(); startRain();
    });
  }
  if (clear) clear.addEventListener('click', async () => { await putBg(null); await showStatus(); startRain(); });
  showStatus();
  const wall = document.getElementById('wall-pick');
  if (wall) {
    wall.value = wallpaper;
    wall.addEventListener('change', async () => {
      wallpaper = wall.value === 'reze' ? 'reze' : 'raindrops';
      try { localStorage.setItem('hub.wallpaper', JSON.stringify(wallpaper)); } catch { /* ignore */ }
      await showStatus(); startRain();
    });
  }

  // RaindropFX loads from a CDN; wait for it briefly, then start (falls back to the still picture).
  let tries = 0;
  (function boot() {
    if (typeof window.RaindropFX === 'function' || tries++ > 20) startRain();
    else setTimeout(boot, 150);
  })();
})();
