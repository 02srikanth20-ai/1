"use strict";
/* =====================================================================
   effects.js - shared helpers, particle system, deep-space environment
   (stars, nebulae, galaxy, planets, shooting stars)
   ===================================================================== */

const rand = (a, b) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

function makeCanvasTexture(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  return new THREE.CanvasTexture(c);
}

function glowTexture(inner = "255,255,255") {
  return makeCanvasTexture(128, 128, (g, w) => {
    const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    gr.addColorStop(0, `rgba(${inner},1)`);
    gr.addColorStop(0.2, `rgba(${inner},0.55)`);
    gr.addColorStop(0.55, `rgba(${inner},0.12)`);
    gr.addColorStop(1, `rgba(${inner},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, w, w);
  });
}

function nebulaTexture(palette) {
  return makeCanvasTexture(512, 512, (g, s) => {
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < 20; i++) {
      const x = rand(0.22, 0.78) * s, y = rand(0.22, 0.78) * s, r = rand(0.1, 0.3) * s;
      const col = palette[i % palette.length];
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(${col},0.3)`);
      gr.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
    }
    g.globalCompositeOperation = "destination-in";
    const m = g.createRadialGradient(s / 2, s / 2, s * 0.08, s / 2, s / 2, s / 2);
    m.addColorStop(0, "rgba(0,0,0,1)"); m.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = m; g.fillRect(0, 0, s, s);
  });
}

function galaxyTexture() {
  return makeCanvasTexture(512, 512, (g, s) => {
    g.globalCompositeOperation = "lighter";
    const core = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s * 0.16);
    core.addColorStop(0, "rgba(255,240,255,0.9)"); core.addColorStop(1, "rgba(140,90,255,0)");
    g.fillStyle = core; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 5000; i++) {
      const arm = i % 2, t = Math.pow(Math.random(), 0.75);
      const a = t * 5.2 + arm * Math.PI, r = t * s * 0.44;
      const x = s / 2 + Math.cos(a) * r + rand(-1, 1) * (6 + t * 18);
      const y = s / 2 + Math.sin(a) * r * 0.62 + rand(-1, 1) * (4 + t * 10);
      g.fillStyle = Math.random() < 0.5 ? `rgba(120,170,255,${rand(0.15, 0.6)})` : `rgba(190,130,255,${rand(0.15, 0.6)})`;
      g.fillRect(x, y, 1.6, 1.6);
    }
  });
}

function planetTexture(palette) {
  return makeCanvasTexture(512, 256, (g, w, h) => {
    g.fillStyle = palette[0]; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) {
      g.fillStyle = palette[1 + (i % (palette.length - 1))];
      g.globalAlpha = rand(0.08, 0.35);
      g.fillRect(0, rand(0, h), w, rand(2, 22));
    }
    g.globalAlpha = 1;
  });
}

/* ------------------------------------------------------------------ */
/* Particle system: one draw call, additive soft points                */
/* ------------------------------------------------------------------ */
class ParticleSystem {
  constructor(scene, max = 3000) {
    this.max = max; this.cursor = 0;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.base = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max).fill(1);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute("aColor", new THREE.BufferAttribute(this.col, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute("aAlpha", new THREE.BufferAttribute(this.alpha, 1));
    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 500 } },
      vertexShader: `
        attribute vec3 aColor; attribute float aSize; attribute float aAlpha;
        uniform float uScale; varying vec3 vColor; varying float vAlpha;
        void main() {
          vColor = aColor; vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = max(aSize * uScale / max(-mv.z, 0.1), 0.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec3 vColor; varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.0, d);
          gl_FragColor = vec4(vColor * (0.6 + a), a * vAlpha);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.geo = geo;
    scene.add(this.points);
  }

  setScale(pixelHeight, fovDeg) {
    this.material.uniforms.uScale.value = (pixelHeight * 0.5) / Math.tan(THREE.MathUtils.degToRad(fovDeg / 2));
  }

  emit(x, y, z, vx, vy, vz, r, g, b, size, life) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
    const k = i * 3;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z;
    this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.col[k] = r; this.col[k + 1] = g; this.col[k + 2] = b;
    this.base[i] = size; this.size[i] = size;
    this.life[i] = life; this.maxLife[i] = life; this.alpha[i] = 1;
  }

  burst(x, y, z, count, speed, hex, size = 0.6, life = 0.8) {
    const c = new THREE.Color(hex);
    for (let n = 0; n < count; n++) {
      const th = Math.random() * Math.PI * 2, ph = Math.acos(rand(-1, 1)), s = speed * rand(0.25, 1);
      this.emit(x, y, z, Math.sin(ph) * Math.cos(th) * s, Math.sin(ph) * Math.sin(th) * s, Math.cos(ph) * s,
        c.r, c.g, c.b, size * rand(0.6, 1.3), life * rand(0.6, 1.2));
    }
  }

  update(dt) {
    const { pos, vel, life, maxLife, alpha, size, base } = this;
    const drag = Math.max(0, 1 - 1.6 * dt);
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      if (life[i] <= 0) { alpha[i] = 0; continue; }
      const k = i * 3;
      pos[k] += vel[k] * dt; pos[k + 1] += vel[k + 1] * dt; pos[k + 2] += vel[k + 2] * dt;
      vel[k] *= drag; vel[k + 1] *= drag;
      const f = life[i] / maxLife[i];
      alpha[i] = f; size[i] = base[i] * (0.4 + 0.6 * f);
    }
    const a = this.geo.attributes;
    a.position.needsUpdate = a.aColor.needsUpdate = a.aSize.needsUpdate = a.aAlpha.needsUpdate = true;
  }

  clear() { this.life.fill(0); this.alpha.fill(0); }
}

/* ------------------------------------------------------------------ */
/* Deep-space environment                                              */
/* ------------------------------------------------------------------ */
class SpaceEnvironment {
  constructor(scene) {
    this.scene = scene;
    this.STAR_COUNT = 6000;
    this.starLimit = this.STAR_COUNT;
    this._stars(); this._nebulae(); this._galaxy(); this._planets(); this._shooting();
  }

  _respawnStar(i, z) {
    const p = this.starPos;
    let x = rand(-190, 190), y = rand(-120, 120);
    if (Math.abs(x) < 7 && Math.abs(y) < 5) x += x < 0 ? -9 : 9;   // keep the flight lane clear
    p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = z;
  }

  _stars() {
    const n = this.STAR_COUNT;
    this.starPos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const tints = [[1, 1, 1], [0.6, 0.85, 1], [0.75, 0.65, 1], [1, 0.9, 0.75], [0.5, 1, 1]];
    for (let i = 0; i < n; i++) {
      this._respawnStar(i, rand(-440, 10));
      const t = pick(tints), b = rand(0.35, 1);
      col[i * 3] = t[0] * b; col[i * 3 + 1] = t[1] * b; col[i * 3 + 2] = t[2] * b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(this.starPos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    this.starGeo = geo;
    const mat = new THREE.PointsMaterial({
      size: 0.75, map: glowTexture(), vertexColors: true, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false,
    });
    this.stars = new THREE.Points(geo, mat);
    this.stars.frustumCulled = false;
    this.scene.add(this.stars);
  }

  _nebulae() {
    const palettes = [["61,123,255", "155,92,255", "39,232,255"], ["155,92,255", "255,61,242", "61,123,255"], ["39,232,255", "61,123,255", "90,60,200"]];
    this.nebulae = [];
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.SpriteMaterial({
        map: nebulaTexture(palettes[i % palettes.length]), transparent: true, opacity: rand(0.45, 0.7),
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false, rotation: rand(0, 6.28),
      });
      const s = new THREE.Sprite(mat);
      this._placeNebula(s, rand(-900, -420));
      this.scene.add(s); this.nebulae.push(s);
    }
  }

  _placeNebula(s, z) {
    const sc = rand(520, 900);
    s.scale.set(sc, sc * rand(0.6, 0.9), 1);
    s.position.set(rand(-420, 420), rand(-220, 220), z);
  }

  _galaxy() {
    const mat = new THREE.SpriteMaterial({ map: galaxyTexture(), transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.galaxy = new THREE.Sprite(mat);
    this.galaxy.scale.set(560, 560, 1);
    this.galaxy.position.set(-300, 170, -1100);
    this.scene.add(this.galaxy);
  }

  _planets() {
    const defs = [
      { pal: ["#1b2a6b", "#3d7bff", "#27e8ff", "#0d1642"], glow: "61,123,255", ring: false },
      { pal: ["#3a1670", "#9b5cff", "#ff3df2", "#1a0838"], glow: "155,92,255", ring: true },
      { pal: ["#0b4a5a", "#27e8ff", "#7dffe0", "#06222e"], glow: "39,232,255", ring: false },
    ];
    this.planets = defs.map((d, i) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.SphereGeometry(1, 40, 28),
        new THREE.MeshStandardMaterial({ map: planetTexture(d.pal), roughness: 1, metalness: 0, emissive: 0x0a0f2a, fog: false }));
      g.add(body);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(d.glow), transparent: true, opacity: 0.55,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      halo.scale.set(3.3, 3.3, 1); g.add(halo);
      if (d.ring) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(1.5, 2.3, 64),
          new THREE.MeshBasicMaterial({ color: 0xb59bff, transparent: true, opacity: 0.35, side: THREE.DoubleSide, fog: false }));
        ring.rotation.x = Math.PI / 2.3; ring.rotation.y = 0.3; g.add(ring);
      }
      const p = { g, body, spin: rand(0.01, 0.05) };
      this._placePlanet(p, -rand(500, 1000) - i * 100, i % 2 ? 1 : -1);
      this.scene.add(g);
      return p;
    });
  }

  _placePlanet(p, z, side) {
    const r = rand(38, 80);
    p.g.scale.setScalar(r);
    p.g.position.set(side * rand(150, 320), rand(-110, 130), z);
  }

  _shooting() {
    this.shooters = [];
    for (let i = 0; i < 3; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 0, 0, -34, 0, 0]), 3));
      geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array([1, 1, 1, 0, 0, 0]), 3));
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      line.visible = false; line.frustumCulled = false;
      this.scene.add(line);
      this.shooters.push({ line, life: 0, dir: new THREE.Vector3() });
    }
    this.shootTimer = rand(1.5, 4);
  }

  setQuality(low) {
    this.starLimit = low ? 2500 : this.STAR_COUNT;
    this.starGeo.setDrawRange(0, this.starLimit);
  }

  update(dt, speed) {
    // stars rush toward the camera
    const p = this.starPos, dz = speed * dt;
    for (let i = 0; i < this.starLimit; i++) {
      const k = i * 3 + 2;
      p[k] += dz;
      if (p[k] > 12) this._respawnStar(i, -440 - rand(0, 30));
    }
    this.starGeo.attributes.position.needsUpdate = true;

    // distant layers drift much slower (parallax)
    for (const n of this.nebulae) {
      n.position.z += speed * 0.05 * dt;
      if (n.position.z > -300) this._placeNebula(n, -rand(900, 1000));
    }
    this.galaxy.material.rotation += dt * 0.004;
    this.galaxy.position.z += speed * 0.01 * dt;
    if (this.galaxy.position.z > -700) this.galaxy.position.z = -1100;
    this.planets.forEach((pl, i) => {
      pl.g.position.z += speed * 0.12 * dt;
      pl.body.rotation.y += pl.spin * dt;
      if (pl.g.position.z > -150) this._placePlanet(pl, -rand(850, 1000), i % 2 ? 1 : -1);
    });

    // shooting stars
    this.shootTimer -= dt;
    if (this.shootTimer <= 0) {
      this.shootTimer = rand(2.5, 6);
      const s = this.shooters.find((q) => q.life <= 0);
      if (s) {
        const dir = Math.random() < 0.5 ? 1 : -1;
        s.dir.set(dir, rand(-0.5, -0.1), 0).normalize();
        s.line.position.set(-dir * rand(60, 170), rand(30, 120), rand(-300, -200));
        s.line.rotation.z = Math.atan2(s.dir.y, s.dir.x);
        s.life = 0.9; s.line.visible = true;
      }
    }
    for (const s of this.shooters) {
      if (s.life <= 0) continue;
      s.life -= dt;
      s.line.position.addScaledVector(s.dir, 280 * dt);
      s.line.material.opacity = clamp(s.life * 2, 0, 1);
      if (s.life <= 0) s.line.visible = false;
    }
  }
}
