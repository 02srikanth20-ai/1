"use strict";
/* =====================================================================
   game.js - game loop, UI screens, input, audio and backend (API) client
   Depends on: three.js, config.js, effects.js, spaceship.js, obstacles.js
   ===================================================================== */
(() => {
  const API_BASE = String((window.SPACE_ESCAPE_CONFIG || {}).API_BASE_URL || "http://localhost:8000").replace(/\/+$/, "");
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const fmt = (n) => Math.floor(n).toLocaleString("en-US");

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };

  /* ------------------------------ settings ------------------------------ */
  const isTouch = (window.matchMedia && matchMedia("(pointer: coarse)").matches) || "ontouchstart" in window;
  const settings = Object.assign({ sound: true, touch: isTouch, quality: "high" }, store.get("se_settings", {}));
  const saveSettings = () => store.set("se_settings", settings);

  /* ------------------------------- session ------------------------------- */
  let session = store.get("se_session", null);        // { token, player }
  let pendingRun = null;                              // finished run waiting for a sign-in
  let lastRun = null;

  const localBest = () => store.get("se_best", 0);
  const bestScore = () => Math.max(localBest(), session ? session.player.best_score || 0 : 0);

  /* ------------------------------- three.js ------------------------------ */
  const canvas = $("#scene");
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  } catch (e) {
    $("#webgl-error").classList.remove("hidden");
    $$(".screen").forEach((s) => s.classList.add("hidden"));
    return;
  }
  renderer.setClearColor(0x03040d, 1);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x050a22, 90, 270);
  const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 2400);
  scene.add(new THREE.AmbientLight(0x4a5a99, 0.9));
  const key = new THREE.DirectionalLight(0x9fc4ff, 1.25); key.position.set(5, 8, 7); scene.add(key);
  const fill = new THREE.DirectionalLight(0xb066ff, 0.8); fill.position.set(-6, -3, 4); scene.add(fill);

  const fx = new ParticleSystem(scene, 3200);
  const env = new SpaceEnvironment(scene);
  const ship = new Spaceship(scene, fx);
  const obstacles = new ObstacleManager(scene, fx);

  const bounds = { bx: 8, by: 4.6 };
  let camZ = 10;
  function resize() {
    const w = window.innerWidth, h = window.innerHeight, aspect = w / h;
    const pr = Math.min(window.devicePixelRatio || 1, settings.quality === "low" ? 1 : 2);
    renderer.setPixelRatio(pr); renderer.setSize(w, h, false);
    camera.aspect = aspect; camera.updateProjectionMatrix();
    fx.setScale(h * pr, 62);
    camZ = aspect < 1 ? 10 + (1 - aspect) * 9 : 10;
    const vh = Math.tan(THREE.MathUtils.degToRad(31)) * camZ;
    bounds.bx = Math.min(13, vh * aspect * 0.82);
    bounds.by = Math.min(6, vh * 0.78);
    obstacles.setField(bounds.bx, bounds.by);
  }
  window.addEventListener("resize", resize);

  /* -------------------------------- audio -------------------------------- */
  const audio = {
    ctx: null,
    unlock() {
      if (!this.ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) this.ctx = new AC(); }
      if (this.ctx && this.ctx.state === "suspended") this.ctx.resume();
    },
    tone(f, d, type = "sine", v = 0.05, slide = 0, delay = 0) {
      if (!settings.sound || !this.ctx) return;
      const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(f, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), t + d);
      g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g); g.connect(this.ctx.destination); o.start(t); o.stop(t + d + 0.03);
    },
    sfx(n) {
      switch (n) {
        case "coin": this.tone(880, 0.07, "sine", 0.045); this.tone(1320, 0.1, "sine", 0.045, 0, 0.06); break;
        case "power": [520, 660, 880].forEach((f, i) => this.tone(f, 0.14, "triangle", 0.06, 0, i * 0.07)); break;
        case "hit": this.tone(160, 0.3, "sawtooth", 0.09, -110); this.tone(90, 0.35, "square", 0.06, -50); break;
        case "shield": this.tone(700, 0.25, "triangle", 0.07, -450); break;
        case "boost": this.tone(220, 0.5, "sawtooth", 0.05, 600); break;
        case "level": [440, 554, 659, 880].forEach((f, i) => this.tone(f, 0.16, "triangle", 0.05, 0, i * 0.08)); break;
        case "over": [330, 262, 196, 130].forEach((f, i) => this.tone(f, 0.35, "sawtooth", 0.07, -20, i * 0.18)); break;
        default: break;
      }
    },
  };
  window.addEventListener("pointerdown", () => audio.unlock(), { passive: true });
  window.addEventListener("keydown", () => audio.unlock());

  /* -------------------------------- state -------------------------------- */
  const S = {
    mode: "menu",          // menu | playing | paused | dying | over
    time: 0, speed: 14,
    score: 0, distance: 0, health: 100, level: 1, elapsed: 0, coins: 0, avoided: 0,
    shield: false, tSpeed: 0, tMagnet: 0, tDouble: 0,
    boostT: 0, boostCd: 0, invuln: 0, shake: 0, dyingT: 0,
  };
  const BOOST_TIME = 2.2, BOOST_COOLDOWN = 7;
  const menuTarget = new THREE.Vector3(3.2, 0.2, 0);

  /* ------------------------------ UI helpers ------------------------------ */
  const screens = $$(".screen");
  function showScreen(id) {
    screens.forEach((s) => s.classList.toggle("hidden", s.id !== "screen-" + id));
    if (id === "home") renderHome();
  }
  function hideScreens() { screens.forEach((s) => s.classList.add("hidden")); }
  let toastTimer = 0;
  function toast(msg) {
    const t = $("#toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
  }
  const cache = {};
  function setText(sel, v) { if (cache[sel] !== v) { cache[sel] = v; $(sel).textContent = v; } }
  function flash(cls) { const f = $("#flash"); f.className = ""; void f.offsetWidth; f.className = cls; }

  function renderHome() {
    setText("#home-best", fmt(bestScore()));
    $("#btn-account").textContent = session ? session.player.username : "Sign in";
  }

  /* -------------------------------- input -------------------------------- */
  const keys = new Set();
  const joy = { x: 0, y: 0, id: null };
  const MOVE_KEYS = { ArrowLeft: "L", KeyA: "L", ArrowRight: "R", KeyD: "R", ArrowUp: "U", KeyW: "U", ArrowDown: "D", KeyS: "D" };
  function typing() { const a = document.activeElement; return a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA"); }

  window.addEventListener("keydown", (e) => {
    if (typing()) return;
    if (MOVE_KEYS[e.code]) { keys.add(MOVE_KEYS[e.code]); if (S.mode === "playing") e.preventDefault(); return; }
    if (e.code === "Space") {
      if (S.mode === "playing") { e.preventDefault(); if (!e.repeat) tryBoost(); }
      return;
    }
    if (e.code === "Escape" || e.code === "KeyP") {
      if (e.repeat) return;
      if (S.mode === "playing") pauseGame();
      else if (S.mode === "paused") resumeGame();
      else if (!$("#auth").classList.contains("hidden")) closeAuth();
      else if (S.mode === "menu" && $("#screen-home").classList.contains("hidden")) showScreen("home");
    }
  });
  window.addEventListener("keyup", (e) => { if (MOVE_KEYS[e.code]) keys.delete(MOVE_KEYS[e.code]); });
  window.addEventListener("blur", () => { keys.clear(); if (S.mode === "playing") pauseGame(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden && S.mode === "playing") pauseGame(); });

  const joyEl = $("#joy"), knob = $("#joy-knob");
  function moveJoy(e) {
    const r = joyEl.getBoundingClientRect();
    let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2), dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const len = Math.hypot(dx, dy); if (len > 1) { dx /= len; dy /= len; }
    joy.x = Math.abs(dx) < 0.12 ? 0 : dx; joy.y = Math.abs(dy) < 0.12 ? 0 : -dy;
    knob.style.transform = `translate(calc(-50% + ${dx * r.width * 0.3}px), calc(-50% + ${dy * r.height * 0.3}px))`;
  }
  function endJoy(e) {
    if (e.pointerId !== joy.id) return;
    joy.id = null; joy.x = joy.y = 0; knob.style.transform = "translate(-50%, -50%)";
  }
  joyEl.addEventListener("pointerdown", (e) => { e.preventDefault(); joy.id = e.pointerId; joyEl.setPointerCapture(e.pointerId); moveJoy(e); });
  joyEl.addEventListener("pointermove", (e) => { if (e.pointerId === joy.id) moveJoy(e); });
  joyEl.addEventListener("pointerup", endJoy); joyEl.addEventListener("pointercancel", endJoy);
  $("#btn-boost").addEventListener("pointerdown", (e) => { e.preventDefault(); if (S.mode === "playing") tryBoost(); });

  function readInput() {
    let x = (keys.has("R") ? 1 : 0) - (keys.has("L") ? 1 : 0), y = (keys.has("U") ? 1 : 0) - (keys.has("D") ? 1 : 0);
    if (x === 0 && y === 0) { x = joy.x; y = joy.y; }
    const len = Math.hypot(x, y); if (len > 1) { x /= len; y /= len; }
    return [x, y];
  }

  function tryBoost() {
    if (S.boostCd > 0 || S.boostT > 0) return;
    S.boostT = BOOST_TIME; S.boostCd = BOOST_COOLDOWN; audio.sfx("boost");
    fx.burst(ship.group.position.x, ship.group.position.y, ship.group.position.z + 1.5, 30, 10, 0xc58bff, 0.8, 0.6);
  }

  /* ------------------------------ game flow ------------------------------ */
  function startGame() {
    audio.unlock();
    Object.assign(S, { mode: "playing", speed: 30, score: 0, distance: 0, health: 100, level: 1, elapsed: 0, coins: 0, avoided: 0,
      shield: false, tSpeed: 0, tMagnet: 0, tDouble: 0, boostT: 0, boostCd: 0, invuln: 0, shake: 0 });
    ship.reset(); obstacles.reset(); fx.clear();
    $("#powerups").innerHTML = ""; chips.clear();
    hideScreens(); $("#auth").classList.add("hidden");
    $("#hud").classList.remove("hidden");
    $("#touch").classList.toggle("hidden", !settings.touch);
    Object.keys(cache).forEach((k) => delete cache[k]);
    showBanner("Level 1");
  }
  function pauseGame() {
    if (S.mode !== "playing") return;
    S.mode = "paused"; keys.clear(); joy.x = joy.y = 0; showScreen("pause");
  }
  function resumeGame() { if (S.mode !== "paused") return; S.mode = "playing"; hideScreens(); }
  function toMenu() {
    S.mode = "menu"; S.speed = 14;
    $("#hud").classList.add("hidden"); $("#touch").classList.add("hidden");
    obstacles.reset(); fx.clear(); ship.reset(); ship.group.position.copy(menuTarget);
    showScreen("home");
  }

  function showBanner(text) {
    const b = $("#level-banner"); b.textContent = text; b.classList.remove("show"); void b.offsetWidth; b.classList.add("show");
  }

  obstacles.cb.onHit = (dmg, pos) => {
    if (S.mode !== "playing" || S.invuln > 0) return false;
    if (S.shield) {
      S.shield = false; ship.setShield(false); S.invuln = 0.7; audio.sfx("shield");
      fx.burst(pos.x, pos.y, pos.z, 30, 12, 0x27e8ff, 0.8, 0.7);
      return true;
    }
    S.health = Math.max(0, S.health - dmg); S.invuln = 1.0; S.shake = 0.9;
    audio.sfx("hit"); flash("hit");
    const p = ship.group.position;
    fx.burst(p.x, p.y, p.z, 26, 10, 0xff7a3d, 0.8, 0.6);
    if (S.health <= 0) beginDeath();
    return true;
  };
  obstacles.cb.onAvoid = (n) => { if (S.mode === "playing") { S.avoided += n; S.score += 25 * n * (S.tDouble > 0 ? 2 : 1); } };
  obstacles.cb.onCollect = (kind, pos) => {
    if (S.mode !== "playing") return;
    const mult = S.tDouble > 0 ? 2 : 1;
    if (kind === "coin") {
      S.coins++; S.score += 50 * mult; audio.sfx("coin"); fx.burst(pos.x, pos.y, pos.z, 8, 5, 0xffd54a, 0.5, 0.4);
      return;
    }
    audio.sfx("power"); fx.burst(pos.x, pos.y, pos.z, 24, 9, POWERUPS[kind].color, 0.8, 0.6);
    toast(POWERUPS[kind].name);
    if (kind === "shield") { S.shield = true; ship.setShield(true); }
    else if (kind === "speed") S.tSpeed = 6;
    else if (kind === "magnet") S.tMagnet = 8;
    else if (kind === "double") S.tDouble = 10;
    else if (kind === "health") { S.health = Math.min(100, S.health + 35); flash("heal"); }
  };

  function beginDeath() {
    S.mode = "dying"; S.dyingT = 1.4;
    const p = ship.group.position;
    fx.burst(p.x, p.y, p.z, 90, 22, 0xff8a3d, 1.2, 1.1);
    fx.burst(p.x, p.y, p.z, 60, 14, 0x9b5cff, 1.0, 1.0);
    fx.burst(p.x, p.y, p.z, 40, 9, 0x27e8ff, 0.8, 0.9);
    ship.group.visible = false; S.shake = 1.4; audio.sfx("over");
  }

  /* ------------------------------ per-frame ------------------------------ */
  const chips = new Map();
  function syncChip(id, label, color, frac) {
    let c = chips.get(id);
    if (frac <= 0) { if (c) { c.el.remove(); chips.delete(id); } return; }
    if (!c) {
      const el = document.createElement("div"); el.className = "pu"; el.style.setProperty("--c", color);
      const span = document.createElement("span"), bar = document.createElement("i");
      el.append(span, bar); $("#powerups").appendChild(el);
      c = { el, span, bar, text: "" }; chips.set(id, c);
    }
    if (c.text !== label) { c.text = label; c.span.textContent = label; }
    c.bar.style.transform = `scaleX(${Math.min(1, frac)})`;
  }

  function baseSpeed(level) { return Math.min(30 + 3 * (level - 1), 80); }

  function updatePlaying(dt) {
    S.elapsed += dt;
    const level = 1 + Math.floor(S.elapsed / 20);
    if (level > S.level) { S.level = level; showBanner("Level " + level); audio.sfx("level"); }

    S.boostT = Math.max(0, S.boostT - dt); S.boostCd = Math.max(0, S.boostCd - dt);
    S.tSpeed = Math.max(0, S.tSpeed - dt); S.tMagnet = Math.max(0, S.tMagnet - dt); S.tDouble = Math.max(0, S.tDouble - dt);
    S.invuln = Math.max(0, S.invuln - dt); S.shake = Math.max(0, S.shake - dt * 2.5);

    const boosting = S.boostT > 0;
    const target = baseSpeed(S.level) * (boosting ? 1.6 : 1) * (S.tSpeed > 0 ? 1.5 : 1);
    S.speed += (target - S.speed) * (1 - Math.exp(-3 * dt));

    const mult = S.tDouble > 0 ? 2 : 1;
    S.distance += S.speed * dt;
    S.score += (10 * dt + S.speed * dt * 0.1) * mult;

    const [ix, iy] = readInput();
    ship.setInput(ix, iy);
    ship.update(dt, bounds, boosting, S.tSpeed > 0, S.time, S.speed, S.invuln > 0);
    obstacles.hint.health = S.health / 100;
    obstacles.update(dt, S.speed, S.level, ship, true, S.tMagnet > 0);
    if (S.mode !== "playing") return;       // died during the obstacle update
    env.update(dt, S.speed);
    updateCamera(dt, boosting);
    updateHud(boosting);
  }

  function updateDying(dt) {
    S.dyingT -= dt; S.shake = Math.max(0, S.shake - dt * 1.2);
    S.speed += (5 - S.speed) * (1 - Math.exp(-2.5 * dt));
    obstacles.update(dt, S.speed, S.level, null, false, false);
    env.update(dt, S.speed);
    updateCamera(dt, false);
    if (S.dyingT <= 0) showGameOver();
  }

  function updateMenu(dt) {
    const aspect = camera.aspect;
    if (aspect > 1.1) menuTarget.set(3.3, 0.1, 0); else menuTarget.set(0, 2.1, 0);
    env.update(dt, 14);
    ship.showcase(dt, S.time, menuTarget);
    const k = 1 - Math.exp(-3 * dt);
    camera.position.x += (0 - camera.position.x) * k;
    camera.position.y += (1.2 - camera.position.y) * k;
    camera.position.z += (9.5 + (aspect < 1 ? (1 - aspect) * 6 : 0) - camera.position.z) * k;
    camera.lookAt(menuTarget.x * 0.35, menuTarget.y * 0.5, 0);
    setFov(55, dt);
  }

  function setFov(target, dt) {
    const f = camera.fov + (target - camera.fov) * (1 - Math.exp(-5 * dt));
    if (Math.abs(f - camera.fov) > 0.01) { camera.fov = f; camera.updateProjectionMatrix(); }
  }

  function updateCamera(dt, boosting) {
    const sp = ship.group.position, k = 1 - Math.exp(-4 * dt);
    const sh = S.shake;
    camera.position.x += (sp.x * 0.5 - camera.position.x) * k;
    camera.position.y += (2.4 + sp.y * 0.45 - camera.position.y) * k;
    camera.position.z += (camZ - camera.position.z) * k;
    if (sh > 0) { camera.position.x += rand(-1, 1) * sh * 0.25; camera.position.y += rand(-1, 1) * sh * 0.25; }
    camera.lookAt(sp.x * 0.3, sp.y * 0.3, -25);
    setFov(62 + (boosting ? 12 : 0) + (S.tSpeed > 0 ? 4 : 0), dt);
  }

  function updateHud(boosting) {
    setText("#hud-score", fmt(S.score));
    setText("#hud-dist", fmt(S.distance) + " m");
    setText("#hud-level", String(S.level));
    const hp = Math.round(S.health);
    setText("#hud-health-text", String(hp));
    const bar = $("#hud-health");
    bar.style.width = hp + "%"; bar.classList.toggle("low", hp <= 30);
    $(".health").setAttribute("aria-valuenow", String(hp));
    const bf = $("#boost-fill");
    if (boosting) { bf.style.transform = `scaleX(${S.boostT / BOOST_TIME})`; setText("#boost-label", "Boosting"); }
    else if (S.boostCd > 0) { bf.style.transform = `scaleX(${1 - S.boostCd / BOOST_COOLDOWN})`; setText("#boost-label", "Recharging"); }
    else { bf.style.transform = "scaleX(1)"; setText("#boost-label", "Boost ready"); }
    syncChip("shield", "Shield", POWERUPS.shield.css, S.shield ? 1 : 0);
    syncChip("speed", "Speed " + Math.ceil(S.tSpeed) + "s", POWERUPS.speed.css, S.tSpeed / 6);
    syncChip("magnet", "Magnet " + Math.ceil(S.tMagnet) + "s", POWERUPS.magnet.css, S.tMagnet / 8);
    syncChip("double", "Double score " + Math.ceil(S.tDouble) + "s", POWERUPS.double.css, S.tDouble / 10);
  }

  /* ------------------------------ game over ------------------------------ */
  function showGameOver() {
    S.mode = "over";
    $("#hud").classList.add("hidden"); $("#touch").classList.add("hidden");
    const run = {
      score: Math.floor(S.score), distance: Math.round(S.distance * 10) / 10, coins: S.coins,
      obstacles_avoided: S.avoided, level: S.level, duration: Math.round(S.elapsed * 100) / 100,
    };
    lastRun = run;
    const prevBest = bestScore();
    const isNew = run.score > prevBest && run.score > 0;
    if (run.score > localBest()) store.set("se_best", run.score);

    setText("#over-score", fmt(run.score));
    setText("#over-dist", fmt(run.distance) + " m");
    setText("#over-best", fmt(Math.max(prevBest, run.score)));
    setText("#over-extra", run.coins + " / " + run.level);
    $("#new-best").classList.toggle("hidden", !isNew);
    showScreen("over");
    if (session) submitRun(run); else offerSignIn(run);
  }

  function setSave(msg, cls = "") { const e = $("#over-save"); e.textContent = msg; e.className = "save " + cls; }
  function setSaveAction(label, fn) {
    const b = $("#btn-save-action");
    if (!label) { b.classList.add("hidden"); b.onclick = null; return; }
    b.textContent = label; b.onclick = fn; b.classList.remove("hidden");
  }
  function offerSignIn(run) {
    pendingRun = run;
    setSave("Sign in to save this score and appear on the leaderboard.");
    setSaveAction("Sign in to save", () => openAuth("login"));
  }
  async function submitRun(run) {
    pendingRun = null; setSaveAction(null);
    setSave("Saving score…");
    try {
      const res = await api("/api/scores", { method: "POST", body: run, auth: true });
      session.player.best_score = res.personal_best; store.set("se_session", session);
      const rank = res.rank ? " You're ranked #" + res.rank + "." : "";
      setSave("Score saved." + rank, "ok");
      setText("#over-best", fmt(res.personal_best));
      renderHome();
    } catch (err) {
      if (!session) { offerSignIn(run); return; }          // token was rejected: signed out
      setSave("Couldn't save the score: " + err.message, "err");
      setSaveAction("Try again", () => submitRun(run));
    }
  }

  /* --------------------------------- API --------------------------------- */
  class ApiError extends Error { constructor(msg, status) { super(msg); this.status = status; } }

  async function api(path, { method = "GET", body, auth = false, timeout = 60000 } = {}) {
    const headers = { Accept: "application/json" };
    if (body) headers["Content-Type"] = "application/json";
    if (auth && session) headers.Authorization = "Bearer " + session.token;
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), timeout);
    let res;
    try {
      res = await fetch(API_BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: ctrl.signal });
    } catch (e) {
      throw new ApiError(e.name === "AbortError"
        ? "The server took too long to answer. It may be waking up, so try again in a moment."
        : "Can't reach the server. Check your connection and the API address in config.js.", 0);
    } finally { clearTimeout(timer); }
    let data = null;
    try { data = await res.json(); } catch (e) { /* empty body */ }
    if (!res.ok) {
      let msg = "Something went wrong (" + res.status + ").";
      if (data && typeof data.detail === "string") msg = data.detail;
      else if (data && Array.isArray(data.detail)) msg = data.detail.map((d) => (d.loc ? d.loc[d.loc.length - 1] + ": " : "") + d.msg).join(". ");
      if (res.status === 401 && auth) signOut(true);
      throw new ApiError(msg, res.status);
    }
    return data;
  }

  function setSession(s) { session = s; store.set("se_session", s); renderHome(); }
  function signOut(expired) {
    session = null; store.set("se_session", null); renderHome();
    if (expired) toast("Your session expired. Please sign in again.");
  }

  async function refreshProfile() {
    if (!session) return;
    try {
      const p = await api("/api/player/" + session.player.id);
      session.player.best_score = p.best_score; store.set("se_session", session); renderHome();
    } catch (e) { if (e.status === 404) signOut(true); }
  }

  async function checkServer() {
    const el = $("#server-status"), label = $("span", el);
    el.className = "status"; label.textContent = "Connecting to server…";
    const slow = setTimeout(() => { label.textContent = "Server is waking up. This can take up to a minute."; }, 4000);
    try {
      await api("/health", { timeout: 70000 });
      el.className = "status on"; label.textContent = "Server online";
      refreshProfile();
    } catch (e) {
      el.className = "status off"; label.textContent = "Server offline. You can still play, but scores won't save.";
    } finally { clearTimeout(slow); }
  }

  /* ------------------------------ leaderboard ------------------------------ */
  async function loadLeaderboard() {
    showScreen("leaderboard");
    const list = $("#lb-list"), state = $("#lb-state"), refresh = $("#lb-refresh");
    list.innerHTML = ""; refresh.disabled = true;
    state.className = "state"; state.textContent = "Loading leaderboard…";
    const slow = setTimeout(() => { state.textContent = "Loading leaderboard… the server may be waking up."; }, 4000);
    try {
      const rows = await api("/api/leaderboard?limit=20");
      if (!rows.length) { state.textContent = "No scores yet. Finish a run while signed in to take the first spot."; return; }
      state.className = "state hidden";
      for (const r of rows) {
        const li = document.createElement("li");
        if (session && session.player.id === r.player_id) li.className = "me";
        const rk = document.createElement("span"), nm = document.createElement("span"), sc = document.createElement("span");
        rk.className = "rk"; rk.textContent = String(r.rank);
        nm.className = "nm"; nm.textContent = r.username;
        sc.className = "sc"; sc.textContent = fmt(r.best_score);
        li.append(rk, nm, sc); list.appendChild(li);
      }
    } catch (e) {
      state.className = "state err"; state.textContent = e.message;
    } finally { clearTimeout(slow); refresh.disabled = false; }
  }

  /* -------------------------------- sign in -------------------------------- */
  let authMode = "login", authBusy = false;
  function openAuth(mode) {
    if (session) { setAuthMode("login", true); } else setAuthMode(mode || "login");
    $("#auth").classList.remove("hidden");
    setTimeout(() => { const f = session ? $("#auth-cancel") : $("#auth-user"); if (f) f.focus(); }, 30);
  }
  function closeAuth() { $("#auth").classList.add("hidden"); }
  function setAuthMode(mode, signedIn = false) {
    authMode = mode;
    $$("#auth-tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === mode));
    const reg = mode === "register";
    $("#auth-title").textContent = signedIn ? session.player.username : reg ? "Create account" : "Sign in";
    $("#auth-submit").textContent = reg ? "Create account" : "Sign in";
    $("#auth-pass").autocomplete = reg ? "new-password" : "current-password";
    $("#auth-hint").classList.toggle("hidden", !reg);
    $("#auth-error").classList.add("hidden");
    $("#auth-form").classList.toggle("hidden", signedIn);
    $("#auth-tabs").classList.toggle("hidden", signedIn);
    $("#auth-signout").hidden = !signedIn;
  }
  $$("#auth-tabs button").forEach((b) => b.addEventListener("click", () => setAuthMode(b.dataset.tab)));
  $("#auth-cancel").addEventListener("click", closeAuth);
  $("#auth").addEventListener("pointerdown", (e) => { if (e.target.id === "auth") closeAuth(); });
  $("#auth-signout").addEventListener("click", () => { signOut(false); closeAuth(); toast("Signed out"); });
  $("#btn-account").addEventListener("click", () => openAuth("login"));

  $("#auth-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (authBusy) return;
    const username = $("#auth-user").value.trim(), password = $("#auth-pass").value;
    const err = $("#auth-error"), btn = $("#auth-submit");
    const fail = (m) => { err.textContent = m; err.classList.remove("hidden"); };
    err.classList.add("hidden");
    if (!username || !password) return fail("Enter a username and password.");
    if (authMode === "register") {
      if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) return fail("Usernames are 3–20 letters, numbers or underscores.");
      if (password.length < 6) return fail("Passwords need at least 6 characters.");
    }
    authBusy = true; btn.disabled = true; const label = btn.textContent; btn.textContent = "Please wait…";
    try {
      const res = await api(authMode === "register" ? "/api/register" : "/api/login", { method: "POST", body: { username, password } });
      setSession({ token: res.token, player: res.player });
      $("#auth-pass").value = "";
      closeAuth(); toast("Signed in as " + res.player.username);
      if (pendingRun && S.mode === "over") submitRun(pendingRun);
    } catch (ex) { fail(ex.message); }
    finally { authBusy = false; btn.disabled = false; btn.textContent = label; }
  });

  /* ---------------------------- buttons & settings ---------------------------- */
  $("#btn-play").addEventListener("click", startGame);
  $$("[data-play]").forEach((b) => b.addEventListener("click", startGame));
  $$("[data-go]").forEach((b) => b.addEventListener("click", () => showScreen(b.dataset.go)));
  $$("[data-back]").forEach((b) => b.addEventListener("click", () => showScreen("home")));
  $("#btn-leaderboard").addEventListener("click", loadLeaderboard);
  $("#lb-refresh").addEventListener("click", loadLeaderboard);
  $("#btn-pause").addEventListener("click", pauseGame);
  $("#btn-resume").addEventListener("click", resumeGame);
  $("#btn-restart-pause").addEventListener("click", startGame);
  $("#btn-menu-pause").addEventListener("click", toMenu);
  $("#btn-restart").addEventListener("click", startGame);
  $("#btn-menu").addEventListener("click", toMenu);

  function applySettings() {
    $("#set-sound").setAttribute("aria-checked", String(settings.sound));
    $("#set-touch").setAttribute("aria-checked", String(settings.touch));
    $$("#set-quality button").forEach((b) => b.classList.toggle("on", b.dataset.q === settings.quality));
    env.setQuality(settings.quality === "low");
    resize();
  }
  $("#set-sound").addEventListener("click", () => { settings.sound = !settings.sound; saveSettings(); applySettings(); audio.unlock(); audio.sfx("coin"); });
  $("#set-touch").addEventListener("click", () => { settings.touch = !settings.touch; saveSettings(); applySettings(); });
  $$("#set-quality button").forEach((b) => b.addEventListener("click", () => { settings.quality = b.dataset.q; saveSettings(); applySettings(); }));
  $("#set-api").textContent = API_BASE;

  /* -------------------------------- main loop -------------------------------- */
  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.04, Math.max(0, (now - last) / 1000)); last = now;
    step(dt);
    renderer.render(scene, camera);
  }
  function step(dt) {
    if (S.mode === "paused") return;
    S.time += dt;
    if (S.mode === "playing") updatePlaying(dt);
    else if (S.mode === "dying") updateDying(dt);
    else updateMenu(dt);
    fx.update(dt);
  }

  // Test hook (used by the headless smoke test; harmless in production).
  window.__SPACE_ESCAPE__ = { S, step, startGame, ship, obstacles, bounds, frame };

  applySettings();
  ship.reset(); ship.group.position.copy(menuTarget);
  camera.position.set(0, 1.2, 9.5);
  renderHome();
  checkServer();
  requestAnimationFrame(frame);
})();
