"use strict";
/* =====================================================================
   obstacles.js - obstacles, enemy ships, coins and power-ups
   Everything spawns far ahead (-Z) and scrolls toward the ship at +Z.
   ===================================================================== */

const SPAWN_Z = 275;
const POWERUPS = {
  shield: { name: "Shield",       color: 0x2de2ff, css: "#2de2ff" },
  speed:  { name: "Speed boost",  color: 0xffa62b, css: "#ffa62b" },
  magnet: { name: "Magnet",       color: 0xb36bff, css: "#b36bff" },
  health: { name: "Health pack",  color: 0x3dff8b, css: "#3dff8b" },
  double: { name: "Double score", color: 0xff3d9a, css: "#ff3d9a" },
};

function roughGeometry(radius, detail, amp, seed) {
  const g = new THREE.IcosahedronGeometry(radius, detail);
  const pos = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const h = Math.sin((Math.round(v.x * 100) + seed) * 12.9898 + Math.round(v.y * 100) * 78.233 + Math.round(v.z * 100) * 37.719) * 43758.5453;
    v.multiplyScalar(1 + ((h - Math.floor(h)) - 0.5) * 2 * amp);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

function buildAssets() {
  const A = {};
  A.asteroidGeos = [roughGeometry(1, 2, 0.3, 1), roughGeometry(1, 2, 0.26, 7), roughGeometry(1, 1, 0.34, 13)];
  A.asteroidMats = [0x6b6680, 0x7a6d62, 0x535b72].map((c) => new THREE.MeshStandardMaterial({
    color: c, roughness: 0.95, metalness: 0.05, flatShading: true, emissive: 0x160a2e, emissiveIntensity: 0.6 }));
  A.rimMat = new THREE.MeshBasicMaterial({ color: 0x9b5cff, wireframe: true, transparent: true, opacity: 0.08 });

  // space mine
  A.mineMat = new THREE.MeshStandardMaterial({ color: 0x2a1226, metalness: 0.7, roughness: 0.35,
    emissive: 0xff1f4d, emissiveIntensity: 0.5 });
  const mine = new THREE.Group();
  mine.add(new THREE.Mesh(new THREE.SphereGeometry(0.8, 20, 14), A.mineMat));
  const spikeGeo = new THREE.ConeGeometry(0.14, 0.62, 6), up = new THREE.Vector3(0, 1, 0);
  const N = 16;
  for (let i = 0; i < N; i++) {
    const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996;
    const dir = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    const s = new THREE.Mesh(spikeGeo, A.mineMat);
    s.position.copy(dir).multiplyScalar(0.98);
    s.quaternion.setFromUnitVectors(up, dir);
    mine.add(s);
  }
  const mglow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture("255,50,90"), transparent: true,
    opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
  mglow.scale.set(4.2, 4.2, 1); mine.add(mglow);
  A.mine = mine;

  // laser parts
  A.beamGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
  A.beamCore = new THREE.MeshBasicMaterial({ color: 0xffe6ff });
  A.beamGlow = new THREE.MeshBasicMaterial({ color: 0xff3df2, transparent: true, opacity: 0.4,
    blending: THREE.AdditiveBlending, depthWrite: false });
  A.postGeo = new THREE.SphereGeometry(0.55, 16, 12);
  A.postMat = new THREE.MeshStandardMaterial({ color: 0x241338, metalness: 0.8, roughness: 0.3, emissive: 0xff3df2, emissiveIntensity: 0.6 });

  // meteor
  A.meteorGeo = new THREE.DodecahedronGeometry(1, 0);
  A.meteorMat = new THREE.MeshStandardMaterial({ color: 0x8a4b2d, emissive: 0xff6a1f, emissiveIntensity: 0.7,
    flatShading: true, roughness: 0.8 });

  // enemy ship
  const enemy = new THREE.Group();
  const eHull = new THREE.MeshStandardMaterial({ color: 0x2b1530, metalness: 0.7, roughness: 0.35, emissive: 0x4a0a2a, emissiveIntensity: 0.6 });
  const eGlow = new THREE.MeshBasicMaterial({ color: 0xff3d6e });
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.75, 2.6, 5), eHull);
  body.rotation.x = Math.PI / 2; enemy.add(body);                  // apex toward +Z (the player)
  const wing = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.1, 1.1), eHull);
  wing.position.z = -0.5; enemy.add(wing);
  for (const s of [-1, 1]) {
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.3, 1.2), eGlow);
    tip.position.set(s * 1.8, 0, -0.5); enemy.add(tip);
  }
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), eGlow);
  eye.position.set(0, 0.3, 0.6); enemy.add(eye);
  const eglow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture("255,61,110"), transparent: true,
    opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
  eglow.scale.set(3, 3, 1); eglow.position.z = 0.5; enemy.add(eglow);
  A.enemy = enemy;

  A.bulletGeo = new THREE.SphereGeometry(0.28, 10, 8);
  A.bulletMat = new THREE.MeshBasicMaterial({ color: 0xff7a9c });
  A.bulletGlow = new THREE.SpriteMaterial({ map: glowTexture("255,61,110"), transparent: true, opacity: 0.9,
    blending: THREE.AdditiveBlending, depthWrite: false });

  // coin
  A.coinGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.12, 22); A.coinGeo.rotateX(Math.PI / 2);
  A.coinMat = new THREE.MeshStandardMaterial({ color: 0xffd54a, emissive: 0xffa800, emissiveIntensity: 0.75, metalness: 0.8, roughness: 0.3 });

  // power-up shapes
  const shapes = {
    shield: new THREE.OctahedronGeometry(0.6),
    speed: (() => { const g = new THREE.ConeGeometry(0.42, 1.1, 4); g.rotateX(-Math.PI / 2); return g; })(),
    magnet: new THREE.TorusGeometry(0.42, 0.17, 10, 18, Math.PI * 1.6),
    health: null,
    double: new THREE.DodecahedronGeometry(0.58),
  };
  A.puShapes = shapes;
  A.puRing = new THREE.TorusGeometry(1.0, 0.05, 8, 32);
  A.puGlowTex = {};
  for (const k in POWERUPS) {
    const c = new THREE.Color(POWERUPS[k].color);
    A.puGlowTex[k] = glowTexture(`${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)}`);
  }
  return A;
}

/* ------------------------------ obstacles ------------------------------ */
class Obstacle {
  constructor(type, mesh, r, dmg, counts = true) {
    Object.assign(this, { type, mesh, r, dmg, counts, hit: false, passed: false, dead: false, vx: 0, vy: 0, vz: 1, boom: 0xff9a55 });
  }
  tick(dt, speed) {
    const p = this.mesh.position;
    this.prevZ = p.z;
    p.z += speed * this.vz * dt; p.x += this.vx * dt; p.y += this.vy * dt;
  }
  /** Sphere test, plus a "swept" check so fast objects can't skip past the ship between frames. */
  collides(ship) {
    const p = this.mesh.position, s = ship.group.position, rr = this.r + ship.radius;
    const dz = p.z - s.z;
    const crossed = this.prevZ !== undefined && (this.prevZ - s.z) * dz <= 0;
    if (Math.abs(dz) > rr && !crossed) return false;
    const dx = p.x - s.x, dy = p.y - s.y;
    return crossed && Math.abs(dz) > rr ? dx * dx + dy * dy < rr * rr : dx * dx + dy * dy + dz * dz < rr * rr;
  }
  onHit(m) {
    m.explode(this.mesh.position, this.boom, this.type === "asteroid" ? 30 : 42);
    this.hit = true; this.dead = true;
  }
}

class Asteroid extends Obstacle {
  tick(dt, speed) {
    super.tick(dt, speed);
    this.mesh.rotation.x += this.rx * dt; this.mesh.rotation.y += this.ry * dt;
  }
}

class Mine extends Obstacle {
  tick(dt, speed, m) {
    super.tick(dt, speed);
    this.mesh.rotation.y += dt * 0.8; this.mesh.rotation.x += dt * 0.5;
    this.mesh.position.y += Math.sin(m.t * 2 + this.phase) * 0.6 * dt;
  }
}

class Laser extends Obstacle {
  constructor(mesh, orient, len, cx, cy, amp, freq, phase) {
    super("laser", mesh, 0.4, 30);
    Object.assign(this, { orient, len, cx, cy, amp, freq, phase, hitCd: 0, boom: 0xff3df2 });
  }
  tick(dt, speed, m) {
    const p = this.mesh.position;
    this.prevZ = p.z;
    p.z += speed * dt;
    const off = Math.sin(m.t * this.freq + this.phase) * this.amp;
    if (this.orient === "h") { p.x = this.cx; p.y = this.cy + off; } else { p.x = this.cx + off; p.y = this.cy; }
    this.hitCd -= dt;
  }
  collides(ship) {
    if (this.hitCd > 0) return false;
    const p = this.mesh.position, s = ship.group.position;
    const crossed = this.prevZ !== undefined && (this.prevZ - s.z) * (p.z - s.z) <= 0;
    if (Math.abs(p.z - s.z) > 0.75 && !crossed) return false;
    let dx, dy;
    if (this.orient === "h") { dx = Math.max(Math.abs(s.x - p.x) - this.len / 2, 0); dy = s.y - p.y; }
    else { dx = s.x - p.x; dy = Math.max(Math.abs(s.y - p.y) - this.len / 2, 0); }
    return Math.hypot(dx, dy) < ship.radius + 0.3;
  }
  onHit(m) { this.hitCd = 1.0; this.hit = true; m.fx.burst(this.mesh.position.x, this.mesh.position.y, this.mesh.position.z, 18, 8, 0xff3df2, 0.5, 0.5); }
}

class Enemy extends Obstacle {
  constructor(mesh) {
    super("enemy", mesh, 1.3, 30);
    Object.assign(this, { state: "approach", holdT: rand(4, 6), fireT: 1.0, phase: rand(0, 6.28), boom: 0xff3d6e });
  }
  tick(dt, speed, m, ship, level) {
    const p = this.mesh.position;
    this.prevZ = p.z;
    if (this.state === "approach") {
      p.z += speed * 0.6 * dt + 12 * dt;
      if (p.z >= -62) this.state = "hold";
    } else if (this.state === "hold") {
      if (ship) {
        const sp = ship.group.position, k = Math.min(1, dt * 1.4);
        p.x += (sp.x + Math.sin(m.t * 1.3 + this.phase) * 4 - p.x) * k;
        p.y += (sp.y * 0.6 + Math.cos(m.t * 1.1 + this.phase) * 2 - p.y) * k;
        this.fireT -= dt;
        if (this.fireT <= 0) { this.fireT = Math.max(0.65, 1.5 - level * 0.07); m.fireBullet(p, sp, level); }
      }
      this.holdT -= dt;
      if (this.holdT <= 0) this.state = "rush";
    } else {
      p.z += (speed * 1.5 + 22) * dt;
    }
    this.mesh.rotation.z = Math.sin(m.t * 2 + this.phase) * 0.25;
  }
}

class Bullet {
  constructor(mesh, vel) { this.mesh = mesh; this.vel = vel; this.life = 4; this.r = 0.35; this.dead = false; }
}

class Pickup {
  constructor(kind, mesh, r) { this.kind = kind; this.mesh = mesh; this.r = r; this.dead = false; this.spin = rand(0, 6); }
}

/* ------------------------------- manager ------------------------------- */
class ObstacleManager {
  constructor(scene, fx) {
    this.scene = scene; this.fx = fx; this.A = buildAssets();
    this.field = { bx: 8, by: 4.5 };
    this.cb = { onHit: () => true, onAvoid: () => {}, onCollect: () => {} };
    this.hint = { health: 1 };
    this.items = []; this.bullets = []; this.pickups = [];
    this.t = 0;
    this.reset();
  }

  reset() {
    for (const o of this.items) this.scene.remove(o.mesh);
    for (const o of this.bullets) this.scene.remove(o.mesh);
    for (const o of this.pickups) this.scene.remove(o.mesh);
    this.items.length = this.bullets.length = this.pickups.length = 0;
    this.tObs = 1.4; this.tCoin = 1.8; this.tPower = 9;
  }

  setField(bx, by) { this.field.bx = bx; this.field.by = by; }

  explode(p, color, n) {
    this.fx.burst(p.x, p.y, p.z, n, 16, color, 0.9, 0.8);
    this.fx.burst(p.x, p.y, p.z, Math.round(n / 3), 7, 0xffffff, 0.6, 0.45);
  }

  _add(list, obj) { this.scene.add(obj.mesh); list.push(obj); return obj; }

  fireBullet(from, to, level) {
    const A = this.A;
    const m = new THREE.Mesh(A.bulletGeo, A.bulletMat);
    m.add(new THREE.Sprite(A.bulletGlow)); m.children[0].scale.set(1.8, 1.8, 1);
    m.position.copy(from);
    const dir = new THREE.Vector3(to.x + rand(-0.6, 0.6), to.y + rand(-0.6, 0.6), to.z).sub(from).normalize();
    this._add(this.bullets, new Bullet(m, dir.multiplyScalar(46 + Math.min(level, 12) * 1.5)));
  }

  /* ------------------------------ spawning ------------------------------ */
  _spawnObstacle(level, ship) {
    const enemies = this.items.filter((o) => o.type === "enemy").length;
    const table = [["asteroid", 5], ["mine", level >= 2 ? 3 : 1.5], ["laser", level >= 2 ? 2.5 : 0],
      ["shower", level >= 3 ? 1.8 : 0], ["enemy", level >= 3 && enemies < 2 ? 1.6 : 0]];
    let total = 0; for (const [, w] of table) total += w;
    let roll = Math.random() * total, type = "asteroid";
    for (const [t, w] of table) { if ((roll -= w) <= 0) { type = t; break; } }
    const aim = Math.min(0.65, 0.25 + level * 0.04);
    const sp = ship ? ship.group.position : { x: 0, y: 0 };
    const { bx, by } = this.field;
    const lane = () => ({
      x: clamp(Math.random() < aim ? sp.x + rand(-3, 3) : rand(-bx - 1, bx + 1), -bx - 2, bx + 2),
      y: clamp(Math.random() < aim ? sp.y + rand(-2.5, 2.5) : rand(-by - 1, by + 1), -by - 1.5, by + 1.5),
    });

    if (type === "asteroid") {
      const A = this.A, s = rand(1.5, 3.0), i = randInt(0, 2), pos = lane();
      const mesh = new THREE.Mesh(A.asteroidGeos[i], A.asteroidMats[randInt(0, 2)]);
      mesh.scale.setScalar(s);
      const rim = new THREE.Mesh(A.asteroidGeos[i], A.rimMat); rim.scale.setScalar(1.04); mesh.add(rim);
      mesh.position.set(pos.x, pos.y, -SPAWN_Z);
      const o = new Asteroid("asteroid", mesh, s * 0.82, 25);
      Object.assign(o, { rx: rand(-1, 1), ry: rand(-1, 1), vx: rand(-1.2, 1.2), vy: rand(-1, 1), boom: 0xc7a3ff });
      this._add(this.items, o);
    } else if (type === "mine") {
      const pos = lane(), mesh = this.A.mine.clone();
      mesh.position.set(pos.x, pos.y, -SPAWN_Z);
      const o = new Mine("mine", mesh, 1.15, 35); o.phase = rand(0, 6.28); o.boom = 0xff2a55;
      this._add(this.items, o);
    } else if (type === "laser") {
      const orient = Math.random() < 0.5 ? "h" : "v";
      const span = orient === "h" ? bx * 2 : by * 2;
      const len = span * rand(0.5, 0.7);
      const A = this.A, mesh = new THREE.Group(), beam = new THREE.Group();
      const core = new THREE.Mesh(A.beamGeo, A.beamCore), glow = new THREE.Mesh(A.beamGeo, A.beamGlow);
      core.scale.set(0.1, len, 0.1); glow.scale.set(0.38, len, 0.38);
      beam.add(core, glow);
      for (const s of [-1, 1]) { const post = new THREE.Mesh(A.postGeo, A.postMat); post.position.y = s * len / 2; beam.add(post); }
      if (orient === "h") beam.rotation.z = Math.PI / 2;
      mesh.add(beam);
      const range = orient === "h" ? by : bx;
      const cx = orient === "h" ? rand(-bx * 0.5, bx * 0.5) : rand(-bx * 0.9, bx * 0.9);
      const cy = orient === "h" ? rand(-by * 0.4, by * 0.4) : rand(-by * 0.5, by * 0.5);
      const amp = Math.min(range * 0.9, rand(2, range)), freq = rand(0.8, 1.6) + level * 0.03;
      mesh.position.set(cx, cy, -SPAWN_Z);
      this._add(this.items, new Laser(mesh, orient, len, cx, cy, amp, freq, rand(0, 6.28)));
    } else if (type === "enemy") {
      const mesh = this.A.enemy.clone();
      mesh.position.set(rand(-bx, bx), rand(-by, by), -SPAWN_Z);
      this._add(this.items, new Enemy(mesh));
    } else if (type === "shower") {
      const count = Math.min(14, 6 + level), dirx = Math.random() < 0.5 ? 1 : -1;
      const tx = clamp(sp.x + rand(-6, 6), -bx, bx), ty = clamp(sp.y + rand(-3, 3), -by, by);
      for (let i = 0; i < count; i++) {
        const z = -SPAWN_Z - i * rand(3, 8), s = rand(0.5, 1.0);
        const vx = dirx * rand(5, 10), vy = -rand(2, 6);
        const t = -z / 1.15 / (this.speed || 40);       // rough arrival time, so the shower crosses the lane
        const mesh = new THREE.Mesh(this.A.meteorGeo, this.A.meteorMat);
        mesh.scale.setScalar(s);
        mesh.position.set(tx + rand(-5, 5) - vx * t, ty + rand(-3, 3) - vy * t, z);
        const o = new Obstacle("meteor", mesh, s * 0.85, 15, i === 0);
        Object.assign(o, { vx, vy, vz: 1.15, boom: 0xff8a3d });
        this._add(this.items, o);
      }
    }
  }

  _spawnCoins() {
    const { bx, by } = this.field, n = randInt(5, 8);
    const kind = pick(["line", "wave", "column"]);
    const x0 = rand(-bx, bx), y0 = rand(-by, by);
    for (let i = 0; i < n; i++) {
      let x = x0, y = y0;
      if (kind === "wave") x = clamp(x0 + Math.sin(i * 0.9) * 3, -bx, bx);
      if (kind === "column") y = clamp(y0 + (i - n / 2) * 1.4, -by, by);
      const mesh = new THREE.Mesh(this.A.coinGeo, this.A.coinMat);
      mesh.position.set(x, y, -SPAWN_Z - i * 3.6);
      this._add(this.pickups, new Pickup("coin", mesh, 0.55));
    }
  }

  _spawnPower() {
    const A = this.A, { bx, by } = this.field;
    const weights = { shield: 3, speed: 2, magnet: 2.5, health: this.hint.health < 0.6 ? 6 : 1.2, double: 2.2 };
    let total = 0; for (const k in weights) total += weights[k];
    let roll = Math.random() * total, kind = "shield";
    for (const k in weights) { if ((roll -= weights[k]) <= 0) { kind = k; break; } }
    const info = POWERUPS[kind], g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: info.color, emissive: info.color, emissiveIntensity: 0.9, metalness: 0.3, roughness: 0.35 });
    if (kind === "health") {
      g.add(new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.34, 0.34), mat), new THREE.Mesh(new THREE.BoxGeometry(0.34, 1.0, 0.34), mat));
    } else g.add(new THREE.Mesh(A.puShapes[kind], mat));
    g.add(new THREE.Mesh(A.puRing, new THREE.MeshBasicMaterial({ color: info.color, transparent: true, opacity: 0.7 })));
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: A.puGlowTex[kind], transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false }));
    sprite.scale.set(4.2, 4.2, 1); g.add(sprite);
    g.position.set(rand(-bx, bx), rand(-by, by), -SPAWN_Z);
    this._add(this.pickups, new Pickup(kind, g, 1.25));
  }

  /* ------------------------------- update ------------------------------- */
  /** ship === null means "no collisions" (used while the ship is exploding). */
  update(dt, speed, level, ship, spawning, magnet) {
    this.t += dt; this.speed = speed;
    this.A.mineMat.emissiveIntensity = 0.45 + 0.4 * Math.sin(this.t * 6);

    if (spawning) {
      this.tObs -= dt; this.tCoin -= dt; this.tPower -= dt;
      if (this.tObs <= 0) { this.tObs = Math.max(0.32, 1.15 - 0.07 * (level - 1)) * rand(0.8, 1.2); this._spawnObstacle(level, ship); }
      if (this.tCoin <= 0) { this.tCoin = rand(2.2, 4); this._spawnCoins(); }
      if (this.tPower <= 0) { this.tPower = rand(11, 17); this._spawnPower(); }
    }
    const sp = ship ? ship.group.position : null;

    for (let i = this.items.length - 1; i >= 0; i--) {
      const o = this.items[i];
      o.tick(dt, speed, this, ship, level);
      const z = o.mesh.position.z;
      if (o.type === "meteor" && Math.random() < dt * 8)
        this.fx.emit(o.mesh.position.x, o.mesh.position.y, z, 0, 0, speed * 0.5, 1, 0.5, 0.15, 0.7, 0.4);
      if (sp && !o.passed && z > sp.z + o.r + 1.2) { o.passed = true; if (o.counts && !o.hit) this.cb.onAvoid(1); }
      if (o.dead || z > 18) { this.scene.remove(o.mesh); this.items.splice(i, 1); continue; }
      if (ship && o.collides(ship) && this.cb.onHit(o.dmg, o.mesh.position, o.type)) o.onHit(this);
      if (o.dead) { this.scene.remove(o.mesh); this.items.splice(i, 1); }
    }

    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i], p = b.mesh.position;
      p.addScaledVector(b.vel, dt); b.life -= dt;
      if (sp) {
        const dx = p.x - sp.x, dy = p.y - sp.y, dz = p.z - sp.z, rr = b.r + ship.radius;
        if (dx * dx + dy * dy + dz * dz < rr * rr && this.cb.onHit(15, p, "bullet")) {
          this.explode(p, 0xff3d6e, 14); b.dead = true;
        }
      }
      if (b.dead || b.life <= 0 || p.z > 14) { this.scene.remove(b.mesh); this.bullets.splice(i, 1); }
    }

    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const c = this.pickups[i], p = c.mesh.position;
      const prevZ = p.z;
      p.z += speed * dt;
      c.spin += dt * 3;
      if (c.kind === "coin") c.mesh.rotation.y = c.spin;
      else { c.mesh.rotation.y = c.spin * 0.7; c.mesh.rotation.x = Math.sin(c.spin) * 0.3; }
      if (sp) {
        const dx = sp.x - p.x, dy = sp.y - p.y, dz = sp.z - p.z, d2 = dx * dx + dy * dy + dz * dz;
        if (magnet && c.kind === "coin" && d2 < 18 * 18 && d2 > 0.01) {
          const d = Math.sqrt(d2), step = Math.min(d, 46 * dt);
          p.x += dx / d * step; p.y += dy / d * step; p.z += dz / d * step;
        }
        const rr = c.r + ship.radius + 0.4;
        const crossed = (prevZ - sp.z) * (p.z - sp.z) <= 0;      // passed through the ship's plane this frame
        if (d2 < rr * rr || (crossed && dx * dx + dy * dy < rr * rr)) { c.dead = true; this.cb.onCollect(c.kind, p); }
      }
      if (c.dead || p.z > 16) { this.scene.remove(c.mesh); this.pickups.splice(i, 1); }
    }
  }
}
