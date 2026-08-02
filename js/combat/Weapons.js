// ============================================================
// Weapons.js — 武装と発射
// 艦の武装クールダウン管理、目標選定、実体弾/ミサイルの飛翔とビームの即時発射を扱う。
// 命中判定・ダメージの計算そのものは Damage.js に委譲する。
// ============================================================

import * as THREE from 'three';
import { BALANCE } from '../data/balance.js';
import { resolveAttack } from './Damage.js';

const TRACER_COLOR = { kinetic: 0xffe9a8, missile: 0xff8a5a };

export class WeaponSystem {
  constructor(effects, { onLog, onFire, onHit } = {}) {
    this.effects = effects;
    this.onLog = onLog || (() => {});
    this.onFire = onFire || (() => {});
    this.onHit = onHit || (() => {});
    this.projectiles = [];
  }

  /** 射撃対象を選定する。focus_fire中は指定目標のみ、それ以外は射程内最近接。 */
  _acquireTarget(ship, enemyFleet) {
    if (ship.currentOrder === 'withdraw') return null;
    if (ship.currentOrder === 'focus_fire' && ship.orderTarget && ship.orderTarget.alive) {
      return ship.orderTarget;
    }
    let best = null;
    let bestDist = Infinity;
    for (const enemy of enemyFleet.combatCapableShips) {
      const d = ship.position.distanceTo(enemy.position);
      if (d < bestDist) {
        bestDist = d;
        best = enemy;
      }
    }
    return best;
  }

  _muzzlePosition(ship) {
    return ship.position.clone().add(new THREE.Vector3(0, ship.type.length * 0.08, 0));
  }

  _logHitOutcome(target, result) {
    if (!result.hit) return;
    if (result.shieldHit && target.shield <= 0) {
      this.onLog(`${target.name}にシールド貫通!`, 'warn');
    }
    if (!target._loggedHeavyDamage && target.armorRatio > 0 && target.armorRatio < BALANCE.HEAVILY_DAMAGED_ARMOR_RATIO) {
      target._loggedHeavyDamage = true;
      this.onLog(`${target.type.name} ${target.name} 大破`, 'danger');
    }
  }

  _fireBeam(ship, target, baseDamage, dist, ownFleet, enemyFleet) {
    const from = this._muzzlePosition(ship);
    const accent = ship.mesh.userData.accentColor;
    this.effects.spawnBeam(from, target.position.clone(), accent);
    if (ownFleet.isPlayer) this.onFire('beam');
    const result = resolveAttack({
      attacker: ship, target, weaponType: 'beam', baseDamage, dist,
      weaponRange: ship.type.weaponRange, attackerFleet: ownFleet, targetFleet: enemyFleet,
    });
    if (result.hit) {
      if (result.shieldHit && target.shield > 0) this.effects.spawnShieldRipple(target.position.clone(), from);
      else this.effects.spawnImpactSpark(target.position.clone());
      this._logHitOutcome(target, result);
      if (target.isPlayer) this.onHit(result.damage, target.isFlagship);
    }
  }

  _fireProjectile(type, ship, target, baseDamage, dist, ownFleet, enemyFleet) {
    const from = this._muzzlePosition(ship);
    const mesh = this.effects.createTracer(TRACER_COLOR[type]);
    mesh.position.copy(from);
    if (ownFleet.isPlayer) this.onFire(type);
    this.projectiles.push({
      type,
      attacker: ship,
      target,
      ownFleet,
      enemyFleet,
      baseDamage,
      launchDist: dist,
      aimPoint: target.position.clone(), // 実体弾は発射時点の位置を狙う(偏差射撃なし=移動目標に外れやすい)
      position: from.clone(),
      mesh,
      speed: BALANCE.WEAPON_MODIFIERS[type].speed,
      smokeTimer: 0,
    });
  }

  _fire(ship, weaponIndex, wCfg, target, ownFleet, enemyFleet, dist, simTime) {
    const fireInterval = BALANCE.WEAPON_FIRE_INTERVAL[wCfg.type];
    const dpsForSlot = (ship.type.mainDPS * wCfg.dpsShare) / wCfg.count;
    const baseDamage = dpsForSlot * fireInterval;
    ship.weaponCooldowns[weaponIndex] = fireInterval;

    if (wCfg.type === 'beam') {
      this._fireBeam(ship, target, baseDamage, dist, ownFleet, enemyFleet);
    } else {
      this._fireProjectile(wCfg.type, ship, target, baseDamage, dist, ownFleet, enemyFleet);
    }
  }

  _updateShipsFire(dt, ships, ownFleet, enemyFleet) {
    for (const ship of ships) {
      if (!ship.alive || ship.dying) continue;
      for (let i = 0; i < ship.weaponCooldowns.length; i++) {
        ship.weaponCooldowns[i] = Math.max(0, ship.weaponCooldowns[i] - dt);
      }
      const target = this._acquireTarget(ship, enemyFleet);
      if (!target) continue;
      const dist = ship.position.distanceTo(target.position);
      if (dist > ship.type.weaponRange) continue;

      ship.type.weapons.forEach((wCfg, idx) => {
        if (ship.weaponCooldowns[idx] > 0) return;
        this._fire(ship, idx, wCfg, target, ownFleet, enemyFleet, dist, 0);
      });
    }
  }

  _updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      const aim = p.type === 'missile' && p.target.alive ? p.target.position : p.aimPoint;
      const toAim = new THREE.Vector3().subVectors(aim, p.position);
      const distLeft = toAim.length();

      // ミサイルは対空値により毎秒確率で迎撃される
      if (p.type === 'missile') {
        const aa = p.target.alive ? p.target.type.aaValue : 0;
        if (Math.random() < aa * BALANCE.MISSILE_AA_INTERCEPT_CHANCE_PER_SEC * dt) {
          this.effects.spawnImpactSpark(p.position.clone());
          this.onLog(`ミサイルを迎撃`, 'info');
          this.effects.disposeTracer(p.mesh);
          this.projectiles.splice(i, 1);
          continue;
        }
        p.smokeTimer -= dt;
        if (p.smokeTimer <= 0) {
          p.smokeTimer = 0.1;
          this.effects.spawnSmokePuff(p.position.clone());
        }
      }

      if (distLeft < 12 || distLeft > p.launchDist + 200) {
        // 着弾(または目標消失で狙い先を大きく外れた場合)
        this.effects.disposeTracer(p.mesh);
        this.projectiles.splice(i, 1);
        if (p.target.alive) {
          const result = resolveAttack({
            attacker: p.attacker, target: p.target, weaponType: p.type, baseDamage: p.baseDamage,
            dist: p.launchDist, weaponRange: p.attacker.type.weaponRange,
            attackerFleet: p.ownFleet, targetFleet: p.enemyFleet,
          });
          if (result.hit) {
            if (result.shieldHit && p.target.shield > 0) this.effects.spawnShieldRipple(p.target.position.clone(), p.position);
            else this.effects.spawnImpactSpark(p.target.position.clone());
            this._logHitOutcome(p.target, result);
            if (p.target.isPlayer) this.onHit(result.damage, p.target.isFlagship);
          }
        }
        continue;
      }

      toAim.normalize();
      p.position.addScaledVector(toAim, p.speed * dt);
      p.mesh.position.copy(p.position);
    }
  }

  update(dt, fleetA, fleetB) {
    this._updateShipsFire(dt, fleetA.combatCapableShips, fleetA, fleetB);
    this._updateShipsFire(dt, fleetB.combatCapableShips, fleetB, fleetA);
    this._updateProjectiles(dt);
  }
}
