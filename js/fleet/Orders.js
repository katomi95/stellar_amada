// ============================================================
// Orders.js — 命令の定義と実行
// 10種の命令メタデータと、CP消費・命令遅延つきディスパッチを行う。
// フェーズ2時点ではメタデータ(UI用)のみ有効。実行ロジックはフェーズ4で仕上げる。
// ============================================================

import { BALANCE } from '../data/balance.js';

export const ORDER_LIST = [
  { id: 'advance',    name: '全艦前進',   nameEn: 'Advance',      key: 'KeyQ', keyLabel: 'Q', cp: BALANCE.ORDER_CP_COST.advance },
  { id: 'focus_fire', name: '集中砲火',   nameEn: 'Focus Fire',   key: 'KeyW', keyLabel: 'W', cp: BALANCE.ORDER_CP_COST.focus_fire },
  { id: 'free_fire',  name: '自由射撃',   nameEn: 'Free Fire',    key: 'KeyE', keyLabel: 'E', cp: BALANCE.ORDER_CP_COST.free_fire },
  { id: 'defensive',  name: '防御姿勢',   nameEn: 'Defensive',    key: 'KeyR', keyLabel: 'R', cp: BALANCE.ORDER_CP_COST.defensive },
  { id: 'charge',     name: '突撃',       nameEn: 'Charge',       key: 'KeyA', keyLabel: 'A', cp: BALANCE.ORDER_CP_COST.charge },
  { id: 'withdraw',   name: '後退',       nameEn: 'Withdraw',     key: 'KeyS', keyLabel: 'S', cp: BALANCE.ORDER_CP_COST.withdraw },
  { id: 'evasive',    name: '回避機動',   nameEn: 'Evasive',      key: 'KeyD', keyLabel: 'D', cp: BALANCE.ORDER_CP_COST.evasive },
  { id: 'launch',     name: '艦載機発進', nameEn: 'Launch',       key: 'KeyF', keyLabel: 'F', cp: BALANCE.ORDER_CP_COST.launch },
  { id: 'detach',     name: '単艦分派',   nameEn: 'Detach',       key: 'KeyG', keyLabel: 'G', cp: BALANCE.ORDER_CP_COST.detach },
  { id: 'regroup',    name: '陣形復帰',   nameEn: 'Regroup',      key: 'KeyH', keyLabel: 'H', cp: BALANCE.ORDER_CP_COST.regroup },
];

export function getOrderDef(id) {
  return ORDER_LIST.find((o) => o.id === id);
}

/**
 * 旗艦から対象艦までの距離に応じた命令遅延(秒)を計算する。
 * 旗艦自身は0.2秒固定。ジャミング/士気低下時は加算・倍率される。
 */
export function computeOrderDelay(fleet, ship) {
  if (ship.isFlagship) return BALANCE.ORDER_DELAY_FLAGSHIP_FIXED;
  const dist = fleet.flagship ? fleet.flagship.position.distanceTo(ship.position) : 0;
  let delay = BALANCE.ORDER_DELAY_BASE + dist * BALANCE.ORDER_DELAY_PER_DIST;
  if (fleet.jammed) delay += BALANCE.ORDER_DELAY_JAMMING_BONUS;
  if (!fleet.flagship || !fleet.flagship.alive) delay *= BALANCE.ORDER_DELAY_FLAGSHIP_LOST_MULT;
  if (fleet.moraleLow) delay *= BALANCE.ORDER_DELAY_MORALE_LOW_MULT;
  return delay;
}

/**
 * 命令を発行する。CPを消費し、対象艦ごとに遅延つきでorderQueueへ積む。
 * ポーズ中でも積める(executeAtはsimTime基準のため再開後に消化される)。
 * @returns {boolean} 発行できたか(CP不足ならfalse)
 */
export function issueOrder(fleet, orderId, targets, simTime, extra = {}) {
  const def = getOrderDef(orderId);
  if (!def) return false;
  if (fleet.cp < def.cp) return false;
  if (!targets || targets.length === 0) return false;

  fleet.cp -= def.cp;
  for (const ship of targets) {
    const delay = computeOrderDelay(fleet, ship);
    ship.receivingOrderUntil = simTime + delay;
    fleet.orderQueue.push({
      ship,
      orderId,
      executeAt: simTime + delay,
      extra,
    });
  }
  return true;
}
