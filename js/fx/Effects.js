// ============================================================
// Effects.js — ビーム・爆発・被弾火花・シールド波紋などの視覚エフェクト
// 生成した一時オブジェクトを配列で保持し、寿命が尽きたら破棄する。
// ゲームロジック(命中判定など)は持たず、純粋に見た目だけを担当する。
// ============================================================

import * as THREE from 'three';

const SPARK_COLOR_HIT = 0xffcf7a;
const SHIELD_COLOR = 0x4fd1ff;

export class EffectsSystem {
  constructor(scene) {
    this.scene = scene;
    this.items = []; // { update(dt): boolean(生存中ならtrue), dispose() }
  }

  _register(obj3d, updateFn, life) {
    this.scene.add(obj3d);
    this.items.push({ obj3d, life, maxLife: life, updateFn });
    return obj3d;
  }

  _flashSprite(position, colorHex, size, life) {
    const mat = new THREE.SpriteMaterial({ color: colorHex, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    sprite.position.copy(position);
    sprite.scale.set(size, size, 1);
    this._register(sprite, (item, dt) => {
      item.life -= dt;
      const t = Math.max(0, item.life / item.maxLife);
      sprite.scale.setScalar(size * (1.4 - t * 0.4));
      mat.opacity = t;
      return item.life > 0;
    }, life);
  }

  /** ビーム: 太めの発光チューブ + 発射点/着弾点のフラッシュ。0.15秒で消滅する。 */
  spawnBeam(from, to, colorHex = 0x4fd1ff) {
    const dir = new THREE.Vector3().subVectors(to, from);
    const length = Math.max(1, dir.length());

    const buildTube = (radius, opacityBase, color) => {
      const geo = new THREE.CylinderGeometry(radius, radius, length, 6, 1, true);
      geo.rotateX(Math.PI / 2);
      geo.translate(0, 0, length / 2);
      const mat = new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: opacityBase, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(from);
      mesh.lookAt(to);
      this._register(mesh, (item, dt) => {
        item.life -= dt;
        const t = Math.max(0, item.life / item.maxLife);
        mat.opacity = opacityBase * t;
        return item.life > 0;
      }, 0.15);
    };

    buildTube(3.2, 0.35, colorHex);       // 外側の発光グロー
    buildTube(1.1, 0.95, 0xffffff);       // 中心の高輝度コア

    this._flashSprite(from, colorHex, 16, 0.12);
    this._flashSprite(to, colorHex, 20, 0.16);
  }

  /** 実体弾の曳光弾スプライト(呼び出し側が毎フレーム位置更新する) */
  createTracer(colorHex = 0xfff2c0) {
    const mat = new THREE.SpriteMaterial({ color: colorHex, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(7, 7, 1);
    this.scene.add(sprite);
    return sprite;
  }

  disposeTracer(sprite) {
    this.scene.remove(sprite);
    sprite.material.dispose();
  }

  /** ミサイルの煙パーティクル(発生源に小さな煙玉を1個残す) */
  spawnSmokePuff(position) {
    const geo = new THREE.SphereGeometry(3.5, 6, 5);
    const mat = new THREE.MeshBasicMaterial({ color: 0x778088, transparent: true, opacity: 0.4 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(position);
    this._register(mesh, (item, dt) => {
      item.life -= dt;
      mesh.scale.multiplyScalar(1 + dt * 1.5);
      mat.opacity = Math.max(0, (item.life / item.maxLife) * 0.4);
      return item.life > 0;
    }, 0.8);
  }

  /** 被弾火花(装甲へのヒット): 白熱コアの閃光 + 火花の飛散 */
  spawnImpactSpark(position) {
    this._flashSprite(position, 0xffffff, 26, 0.13);

    const count = 26;
    const positions = new Float32Array(count * 3);
    const velocities = [];
    for (let i = 0; i < count; i++) {
      positions[i * 3] = position.x;
      positions[i * 3 + 1] = position.y;
      positions[i * 3 + 2] = position.z;
      const speed = 70 + Math.random() * 120;
      velocities.push(new THREE.Vector3(
        (Math.random() - 0.5) * speed,
        (Math.random() - 0.5) * speed,
        (Math.random() - 0.5) * speed
      ));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({ color: SPARK_COLOR_HIT, size: 6.5, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
    const points = new THREE.Points(geo, mat);
    this._register(points, (item, dt) => {
      item.life -= dt;
      const arr = geo.attributes.position.array;
      for (let i = 0; i < count; i++) {
        velocities[i].y -= 60 * dt; // わずかな重力で散り方に勢いを出す
        arr[i * 3] += velocities[i].x * dt;
        arr[i * 3 + 1] += velocities[i].y * dt;
        arr[i * 3 + 2] += velocities[i].z * dt;
      }
      geo.attributes.position.needsUpdate = true;
      mat.opacity = Math.max(0, item.life / item.maxLife);
      return item.life > 0;
    }, 0.55);
  }

  /** シールドヒット時の六角形波紋(二重リング + 火花) */
  spawnShieldRipple(position, normalHintPosition) {
    const makeRing = (delay, maxScale, opacityBase) => {
      const geo = new THREE.RingGeometry(2, 4, 6);
      const mat = new THREE.MeshBasicMaterial({ color: SHIELD_COLOR, transparent: true, opacity: opacityBase, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
      const ring = new THREE.Mesh(geo, mat);
      ring.position.copy(position);
      ring.lookAt(normalHintPosition || position.clone().add(new THREE.Vector3(0, 0, 1)));
      const life = 0.45 + delay;
      this._register(ring, (item, dt) => {
        item.life -= dt;
        if (item.life > life - delay) return true;
        const t = 1 - Math.max(0, item.life) / (life - delay);
        const s = 1 + t * maxScale;
        ring.scale.set(s, s, 1);
        mat.opacity = Math.max(0, (1 - t) * opacityBase);
        return item.life > 0;
      }, life);
    };
    makeRing(0, 22, 0.95);
    makeRing(0.06, 14, 0.6);
    this._flashSprite(position, SHIELD_COLOR, 22, 0.18);
  }

  /** 撃沈: 多段階の爆発(閃光×4 + 衝撃波リング + 煙) → 破片が飛散してフェードアウト */
  spawnExplosion(position, scale = 1) {
    const stageColors = [0xffffff, 0xfff2c0, 0xff9a4d, 0xff5a3d];

    // 中心の閃光(多段階、白熱→赤へ)
    for (let i = 0; i < stageColors.length; i++) {
      const delay = i * 0.12;
      const geo = new THREE.SphereGeometry(10 * scale, 10, 8);
      const mat = new THREE.MeshBasicMaterial({ color: stageColors[i], transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(position);
      const life = 1.1 + delay;
      this._register(mesh, (item, dt) => {
        item.life -= dt;
        if (item.life > life - delay) return true;
        const t = 1 - Math.max(0, item.life) / (life - delay);
        mesh.scale.setScalar(1 + t * 14);
        mat.opacity = Math.max(0, (1 - t) * 0.95);
        return item.life > 0;
      }, life);
    }

    // 衝撃波リング(平面が急速に拡大してフェード)
    const shockGeo = new THREE.RingGeometry(1, 1.6, 32);
    const shockMat = new THREE.MeshBasicMaterial({ color: 0xffe6c2, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
    const shock = new THREE.Mesh(shockGeo, shockMat);
    shock.position.copy(position);
    shock.rotation.x = Math.PI / 2;
    this._register(shock, (item, dt) => {
      item.life -= dt;
      const t = 1 - Math.max(0, item.life) / item.maxLife;
      const s = 1 + t * 40 * scale;
      shock.scale.set(s, s, 1);
      shockMat.opacity = Math.max(0, (1 - t) * 0.9);
      return item.life > 0;
    }, 0.6);

    // 煙(拡散して薄れる残留雲)
    for (let i = 0; i < 3; i++) {
      const geo = new THREE.SphereGeometry(6 * scale, 8, 6);
      const mat = new THREE.MeshBasicMaterial({ color: 0x444444, transparent: true, opacity: 0.5 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(position).add(new THREE.Vector3((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10));
      this._register(mesh, (item, dt) => {
        item.life -= dt;
        mesh.scale.multiplyScalar(1 + dt * 0.8);
        mat.opacity = Math.max(0, (item.life / item.maxLife) * 0.5);
        return item.life > 0;
      }, 2.2 + Math.random() * 0.6);
    }

    // 破片(3〜5個)が飛散
    const debrisCount = 3 + Math.floor(Math.random() * 3);
    for (let i = 0; i < debrisCount; i++) {
      const geo = new THREE.BoxGeometry(6 * scale, 4 * scale, 10 * scale);
      const mat = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.7, metalness: 0.6, transparent: true, opacity: 1, emissive: 0x552200, emissiveIntensity: 0.6 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(position);
      const vel = new THREE.Vector3((Math.random() - 0.5) * 110, (Math.random() - 0.2) * 80, (Math.random() - 0.5) * 110);
      const rotVel = new THREE.Vector3(Math.random() * 4, Math.random() * 4, Math.random() * 4);
      this._register(mesh, (item, dt) => {
        item.life -= dt;
        mesh.position.addScaledVector(vel, dt);
        vel.multiplyScalar(1 - dt * 0.6); // 空気抵抗でだんだん減速
        mesh.rotation.x += rotVel.x * dt;
        mesh.rotation.y += rotVel.y * dt;
        mesh.rotation.z += rotVel.z * dt;
        mat.opacity = Math.max(0, item.life / item.maxLife);
        mat.emissiveIntensity = Math.max(0, (item.life / item.maxLife) * 0.6);
        return item.life > 0;
      }, 2.8);
    }
  }

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i];
      const alive = item.updateFn(item, dt);
      if (!alive) {
        this.scene.remove(item.obj3d);
        item.obj3d.traverse?.((o) => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) o.material.dispose();
        });
        if (item.obj3d.geometry) item.obj3d.geometry.dispose();
        if (item.obj3d.material) item.obj3d.material.dispose();
        this.items.splice(i, 1);
      }
    }
  }
}
