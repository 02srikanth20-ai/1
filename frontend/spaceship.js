"use strict";
/* =====================================================================
   spaceship.js - the player's ship: 3D model, movement, engines, shield
   The ship flies toward -Z. The world scrolls toward +Z.
   ===================================================================== */

class Spaceship {
  constructor(scene, fx) {
    this.fx = fx;
    this.radius = 0.85;
    this.group = new THREE.Group();
    this.model = new THREE.Group();
    this.group.add(this.model);
    this.vel = new THREE.Vector2();
    this.input = new THREE.Vector2();
    this.shieldOn = false;
    this.acc = 0;
    this.engines = [new THREE.Vector3(-0.38, -0.02, 1.5), new THREE.Vector3(0.38, -0.02, 1.5)];
    this._tmp = new THREE.Vector3();
    this._back = new THREE.Vector3();
    this._build();
    scene.add(this.group);
  }

  _build() {
    const hull = new THREE.MeshStandardMaterial({ color: 0xb4c8ee, metalness: 0.7, roughness: 0.3, emissive: 0x0b1433 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b2650, metalness: 0.6, roughness: 0.4, emissive: 0x070b20 });
    const cyan = new THREE.MeshBasicMaterial({ color: 0x27e8ff });
    const violet = new THREE.MeshBasicMaterial({ color: 0x9b5cff });
    const m = this.model;

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.55, 1.9, 14), hull);
    body.rotation.x = -Math.PI / 2; body.position.z = 0.1; m.add(body);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.9, 14), hull);
    nose.rotation.x = -Math.PI / 2; nose.position.z = -1.8; m.add(nose);

    // swept wings (extruded outline)
    const shape = new THREE.Shape();
    shape.moveTo(0, -0.5); shape.lineTo(2.8, 0.9); shape.lineTo(2.8, 1.3); shape.lineTo(0, 0.95); shape.closePath();
    const wingGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.07, bevelEnabled: false });
    for (const side of [1, -1]) {
      const wing = new THREE.Mesh(wingGeo, dark.clone());
      wing.material.side = THREE.DoubleSide;
      wing.rotation.x = Math.PI / 2; wing.scale.x = side; wing.position.set(side * 0.3, 0.0, 0.1);
      m.add(wing);
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.9), violet);
      tip.position.set(side * 3.08, -0.03, 1.28); m.add(tip);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 1.3), cyan);
      edge.position.set(side * 0.62, 0.42, 0.2); m.add(edge);
    }

    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.55, 0.95), dark);
    fin.position.set(0, 0.55, 0.75); m.add(fin);
    const finTip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.95), cyan);
    finTip.position.set(0, 0.84, 0.75); m.add(finTip);

    const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.34, 18, 12),
      new THREE.MeshStandardMaterial({ color: 0x0a3d66, emissive: 0x27e8ff, emissiveIntensity: 0.55,
        metalness: 1, roughness: 0.1, transparent: true, opacity: 0.88 }));
    cockpit.scale.set(1, 0.7, 1.9); cockpit.position.set(0, 0.4, -0.35); m.add(cockpit);

    // engines + flames
    this.flames = [];
    const glowTex = glowTexture("39,232,255");
    for (const e of this.engines) {
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.75, 14), dark);
      nozzle.rotation.x = Math.PI / 2; nozzle.position.set(e.x, e.y, 1.1); m.add(nozzle);
      const disk = new THREE.Mesh(new THREE.CircleGeometry(0.19, 16), cyan);
      disk.position.set(e.x, e.y, 1.49); m.add(disk);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.17, 1.3, 12),
        new THREE.MeshBasicMaterial({ color: 0x5be9ff, transparent: true, opacity: 0.65,
          blending: THREE.AdditiveBlending, depthWrite: false }));
      flame.rotation.x = Math.PI / 2; flame.position.set(e.x, e.y, 2.1); m.add(flame);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false }));
      glow.scale.set(1.8, 1.8, 1); glow.position.set(e.x, e.y, 1.6); m.add(glow);
      this.flames.push({ flame, glow });
    }

    this.light = new THREE.PointLight(0x27e8ff, 1.4, 14);
    this.light.position.set(0, -0.6, 2.2);
    this.group.add(this.light);

    // shield bubble
    this.shield = new THREE.Group();
    this.shield.add(new THREE.Mesh(new THREE.SphereGeometry(2.1, 28, 18),
      new THREE.MeshBasicMaterial({ color: 0x27e8ff, transparent: true, opacity: 0.12,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })));
    this.shield.add(new THREE.Mesh(new THREE.SphereGeometry(2.12, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0x6fd8ff, wireframe: true, transparent: true, opacity: 0.22,
        blending: THREE.AdditiveBlending, depthWrite: false })));
    this.shield.visible = false;
    this.group.add(this.shield);
  }

  reset() {
    this.group.position.set(0, 0, 0);
    this.group.rotation.set(0, 0, 0);
    this.model.rotation.set(0, 0, 0);
    this.model.visible = true;
    this.group.visible = true;
    this.vel.set(0, 0); this.input.set(0, 0);
    this.setShield(false);
  }

  setInput(x, y) { this.input.set(x, y); }

  setShield(on) { this.shieldOn = on; this.shield.visible = on; }

  /** Gameplay update. */
  update(dt, bounds, boosting, speedPickup, t, worldSpeed, invulnerable) {
    const maxV = 17 * (speedPickup ? 1.3 : 1) * (boosting ? 1.1 : 1);
    const k = 1 - Math.exp(-10 * dt);
    this.vel.x += (this.input.x * maxV - this.vel.x) * k;
    this.vel.y += (this.input.y * maxV - this.vel.y) * k;
    const p = this.group.position;
    p.x += this.vel.x * dt; p.y += this.vel.y * dt;
    if (p.x > bounds.bx) { p.x = bounds.bx; this.vel.x = Math.min(0, this.vel.x); }
    if (p.x < -bounds.bx) { p.x = -bounds.bx; this.vel.x = Math.max(0, this.vel.x); }
    if (p.y > bounds.by) { p.y = bounds.by; this.vel.y = Math.min(0, this.vel.y); }
    if (p.y < -bounds.by) { p.y = -bounds.by; this.vel.y = Math.max(0, this.vel.y); }

    const r = this.model.rotation;
    r.z += (-this.vel.x * 0.045 - r.z) * k;   // bank into the turn
    r.x += (this.vel.y * 0.03 - r.x) * k;     // pitch
    r.y += (-this.vel.x * 0.02 - r.y) * k;    // yaw
    this.model.visible = !invulnerable || Math.floor(t * 16) % 2 === 0;

    this._animateEngines(dt, t, boosting, worldSpeed);
    this._animateShield(t);
  }

  /** Menu showcase: hover, turn slowly, burn engines. */
  showcase(dt, t, target) {
    const p = this.group.position;
    const k = 1 - Math.exp(-3 * dt);
    p.x += (target.x - p.x) * k;
    p.y += (target.y + Math.sin(t * 1.2) * 0.25 - p.y) * k;
    p.z += (0 - p.z) * k;
    this.model.rotation.y = Math.sin(t * 0.45) * 0.55 - 0.35;
    this.model.rotation.z = Math.sin(t * 0.8) * 0.18;
    this.model.rotation.x = Math.sin(t * 0.6) * 0.06;
    this.model.visible = true;
    this._animateEngines(dt, t, false, 14);
    this._animateShield(t);
  }

  _animateEngines(dt, t, boosting, worldSpeed) {
    const len = (boosting ? 1.9 : 1.0) + Math.sin(t * 40) * 0.12;
    for (const f of this.flames) {
      f.flame.scale.set(1, len, 1);
      f.flame.position.z = 1.5 + 0.65 * len;
      f.flame.material.color.setHex(boosting ? 0xc58bff : 0x5be9ff);
      const g = (boosting ? 2.6 : 1.8) + Math.sin(t * 30) * 0.15;
      f.glow.scale.set(g, g, 1);
    }
    this.light.intensity = boosting ? 2.4 : 1.4;

    // engine particles stream backwards from the nozzles
    this.group.updateMatrixWorld(true);
    this._back.set(0, 0, 1).transformDirection(this.model.matrixWorld);
    this.acc += dt * (boosting ? 260 : 120);
    const c = boosting ? [0.78, 0.4, 1] : [0.15, 0.9, 1];
    while (this.acc >= 1) {
      this.acc -= 1;
      const e = this.engines[Math.random() < 0.5 ? 0 : 1];
      this._tmp.copy(e); this.model.localToWorld(this._tmp);
      const s = worldSpeed * 0.3 + 4;
      this.fx.emit(this._tmp.x, this._tmp.y, this._tmp.z,
        this._back.x * s + rand(-0.5, 0.5), this._back.y * s + rand(-0.5, 0.5), this._back.z * s,
        c[0], c[1], c[2], boosting ? rand(0.5, 0.9) : rand(0.3, 0.55), rand(0.3, 0.55));
    }
  }

  _animateShield(t) {
    if (!this.shield.visible) return;
    const s = 1 + Math.sin(t * 5) * 0.03;
    this.shield.scale.setScalar(s);
    this.shield.rotation.y += 0.01; this.shield.rotation.x += 0.004;
  }
}
