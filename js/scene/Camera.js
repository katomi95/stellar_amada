// ============================================================
// Camera.js — 戦術カメラ制御
// 3モード: TACTICAL(俯瞰・軌道), FLAGSHIP(旗艦追従), CINEMATIC(演出的自動旋回)
// 常にイージング(lerp)をかけてカクつきを防ぐ。
// ============================================================

import * as THREE from 'three';
import { BALANCE } from '../data/balance.js';

export const CAMERA_MODES = ['tactical', 'flagship', 'cinematic'];

export class TacticalCamera {
  constructor(aspect) {
    this.camera = new THREE.PerspectiveCamera(50, aspect, 1, 20000);

    this.mode = 'tactical';
    this.modeIndex = 0;

    // 軌道パラメータ
    this.yaw = Math.PI * 0.15;
    this.pitch = 0.85; // 0=真横, PI/2に近いほど真上から
    this.distance = 1400;
    this.targetDistance = 1400;

    // 注視点(実際に描画に使う値。desiredへ毎フレームイージング)
    this.target = new THREE.Vector3(0, 0, 0);
    this.desiredTarget = new THREE.Vector3(0, 0, 0);

    this.desiredPosition = new THREE.Vector3();

    this._cineTime = 0;

    // 被弾・爆発時のカメラシェイク
    this._shakeStrength = 0;
    this._shakeDecay = 3.5; // 1秒あたりの減衰係数
    this._shakeOffset = new THREE.Vector3();
  }

  /** 爆発・被弾などの演出でカメラを揺らす。距離減衰込みで呼び出し側が強さを決める。 */
  triggerShake(strength) {
    this._shakeStrength = Math.min(60, this._shakeStrength + strength);
  }

  setMode(mode) {
    if (!CAMERA_MODES.includes(mode)) return;
    this.mode = mode;
  }

  cycleMode() {
    this.modeIndex = (this.modeIndex + 1) % CAMERA_MODES.length;
    this.mode = CAMERA_MODES[this.modeIndex];
    return this.mode;
  }

  orbit(dx, dy) {
    if (this.mode === 'flagship') {
      // 追従モードでも視点回転は許可
    }
    this.yaw -= dx * 0.005;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.004, 0.15, 1.45);
  }

  zoom(delta) {
    this.targetDistance = THREE.MathUtils.clamp(
      this.targetDistance + delta * 0.6,
      BALANCE.CAMERA_ZOOM_MIN,
      BALANCE.CAMERA_ZOOM_MAX
    );
  }

  /** 矢印キーによる注視点パン(戦術俯瞰モードのみ有効) */
  pan(dx, dz, dt) {
    if (this.mode !== 'tactical') return;
    const speed = (this.distance * 0.6 + 200) * dt;
    const forward = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const right = new THREE.Vector3(forward.z, 0, -forward.x);
    this.desiredTarget.addScaledVector(right, dx * speed);
    this.desiredTarget.addScaledVector(forward, -dz * speed);
  }

  focusOn(vec3) {
    this.desiredTarget.copy(vec3);
  }

  update(dt, flagshipPosition) {
    this.distance = THREE.MathUtils.lerp(this.distance, this.targetDistance, Math.min(1, dt * BALANCE.CAMERA_EASE));

    if (this.mode === 'flagship' && flagshipPosition) {
      this.desiredTarget.copy(flagshipPosition);
    } else if (this.mode === 'cinematic') {
      this._cineTime += dt;
      if (flagshipPosition) this.desiredTarget.copy(flagshipPosition);
      this.yaw += dt * 0.08;
      this.pitch = 0.5 + Math.sin(this._cineTime * 0.15) * 0.25;
    }

    const easeT = Math.min(1, dt * BALANCE.CAMERA_EASE);
    this.target.lerp(this.desiredTarget, easeT);

    const horizR = Math.cos(this.pitch) * this.distance;
    const y = Math.sin(this.pitch) * this.distance;
    this.desiredPosition.set(
      this.target.x + Math.sin(this.yaw) * horizR,
      this.target.y + y,
      this.target.z + Math.cos(this.yaw) * horizR
    );

    this.camera.position.lerp(this.desiredPosition, easeT);

    // シェイク: 減衰する乱数オフセットをカメラ位置に加算してから注視点を向く
    if (this._shakeStrength > 0.01) {
      this._shakeOffset.set(
        (Math.random() - 0.5) * this._shakeStrength,
        (Math.random() - 0.5) * this._shakeStrength,
        (Math.random() - 0.5) * this._shakeStrength
      );
      this.camera.position.add(this._shakeOffset);
      this._shakeStrength = Math.max(0, this._shakeStrength - this._shakeStrength * this._shakeDecay * dt);
    }

    this.camera.lookAt(this.target);
  }

  setAspect(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
