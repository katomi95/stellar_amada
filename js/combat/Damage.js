// ============================================================
// Damage.js — 命中判定・ダメージ解決
// 命中率とダメージ量を仕様どおりの計算式で求める純粋なロジック。
// シーンやDOMには一切触れない(視覚効果はEffects.js、状態変更はShip.jsが担当)。
// ============================================================

import * as THREE from 'three';
import { BALANCE } from '../data/balance.js';

/** 目標の艦首方向を基準に、攻撃元が側面/後方(flank)にいるかを判定する */
export function isFlankHit(attackerPos, target) {
  const toAttacker = new THREE.Vector3().subVectors(attackerPos, target.position);
  toAttacker.y = 0;
  if (toAttacker.lengthSq() < 1) return false;
  toAttacker.normalize();
  const forward = target.getForwardVector();
  const angleDeg = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(forward.dot(toAttacker), -1, 1)));
  return angleDeg > BALANCE.FLANK_ANGLE_DEG;
}

/**
 * 命中率を計算する。
 * 命中率 = 基礎命中率 × (1 - 目標の回避率) × 距離補正 × 命令補正 × 陣形補正
 */
export function computeHitChance({ attacker, target, weaponType, dist, weaponRange, attackerFleet, targetFleet }) {
  const mod = BALANCE.WEAPON_MODIFIERS[weaponType];
  let chance = mod.baseAccuracy;

  // 距離補正: 射程50%以内は1.0、射程端で0.6へ線形減衰
  const rangeRatio = THREE.MathUtils.clamp(dist / weaponRange, 0, 1);
  const falloffT = THREE.MathUtils.clamp((rangeRatio - 0.5) / 0.5, 0, 1);
  chance *= THREE.MathUtils.lerp(BALANCE.HIT_RANGE_FALLOFF_NEAR, BALANCE.HIT_RANGE_FALLOFF_FAR, falloffT);

  // 攻撃側の命令補正(命中率に関わるもの: 突撃)
  if (attacker.currentOrder === 'charge') {
    chance *= BALANCE.ORDER_EFFECTS.charge.accuracyMult;
  }

  // 攻撃側の士気低下(残存率がしきい値未満)
  if (attackerFleet && attackerFleet.moraleLow) {
    chance *= BALANCE.MORALE_LOW_ACCURACY_MULT;
  }

  // 敵AIの難易度による命中率補正
  if (attackerFleet && attackerFleet.aiAccuracyMult) {
    chance *= attackerFleet.aiAccuracyMult;
  }

  // 目標側の被命中率補正(命令)
  if (target.currentOrder === 'evasive') {
    chance *= BALANCE.ORDER_EFFECTS.evasive.incomingHitChanceMult;
  } else if (target.currentOrder === 'withdraw') {
    chance *= (1 - BALANCE.ORDER_EFFECTS.withdraw.evasionBonus);
  } else if (target.currentOrder === 'charge') {
    chance *= BALANCE.ORDER_EFFECTS.charge.incomingHitChanceMult;
  }

  // 目標側の陣形補正(楔形: 被命中率-20%)
  if (targetFleet) {
    const tb = targetFleet.getFormationBonus();
    if (tb.incomingHitChanceMult) chance *= tb.incomingHitChanceMult;
  }

  return THREE.MathUtils.clamp(chance, 0.03, 0.99);
}

/**
 * 命中した場合の最終ダメージ量(生値。シールド/装甲への配分はShip.receiveDamageが行う)を計算する。
 */
export function computeDamage({ attacker, target, baseDamage, attackerFleet, targetFleet }) {
  let dmg = baseDamage;

  // 攻撃側の命令補正
  if (attacker.currentOrder === 'focus_fire') dmg *= BALANCE.ORDER_EFFECTS.focus_fire.damageMult;
  if (attacker.currentOrder === 'defensive') dmg *= BALANCE.ORDER_EFFECTS.defensive.damageMult;
  if (attacker.currentOrder === 'evasive') dmg *= BALANCE.ORDER_EFFECTS.evasive.damageMult;
  if (attacker.currentOrder === 'charge') {
    const dist = attacker.position.distanceTo(target.position);
    if (dist < attacker.type.weaponRange * 0.3) dmg *= BALANCE.ORDER_EFFECTS.charge.closeRangeDamageMult;
  }

  const flank = isFlankHit(attacker.position, target);

  // 攻撃側の陣形補正
  if (attackerFleet) {
    const ab = attackerFleet.getFormationBonus();
    if (ab.forwardDamageMult) dmg *= ab.forwardDamageMult;
    if (ab.damageMult) dmg *= ab.damageMult;
    if (ab.flankDamageMult && flank) dmg *= ab.flankDamageMult;
  }

  // 目標側の陣形補正(被ダメージ)
  if (targetFleet) {
    const tb = targetFleet.getFormationBonus();
    if (tb.sideDamageTakenMult && flank) dmg *= tb.sideDamageTakenMult;
    if (tb.frontDamageTakenMult && !flank) dmg *= tb.frontDamageTakenMult;
    if (tb.centerDamageTakenMult && (target.isCarrier || target.isSupport)) dmg *= tb.centerDamageTakenMult;
    if (tb.aoeDamageMult && target.currentOrder === '__aoe__') dmg *= tb.aoeDamageMult; // 予約(範囲攻撃実装時用)
  }

  if (flank) dmg *= BALANCE.FLANK_DAMAGE_BONUS;

  return { damage: dmg, flank };
}

/**
 * 命中判定からダメージ適用までを一括で行う。
 * @returns {{hit:boolean, damage:number, flank:boolean}}
 */
export function resolveAttack({ attacker, target, weaponType, baseDamage, dist, weaponRange, attackerFleet, targetFleet }) {
  const hitChance = computeHitChance({ attacker, target, weaponType, dist, weaponRange, attackerFleet, targetFleet });
  const hit = Math.random() < hitChance;
  if (!hit) return { hit: false, damage: 0, flank: false };

  const { damage, flank } = computeDamage({ attacker, target, baseDamage, attackerFleet, targetFleet });
  const shieldHitBefore = target.shield > 0;
  target.receiveDamage(damage, BALANCE.WEAPON_MODIFIERS[weaponType]);
  return { hit: true, damage, flank, shieldHit: shieldHitBefore };
}
