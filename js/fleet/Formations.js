// ============================================================
// Formations.js — 陣形定義とスロット座標計算
// 「旗艦を原点(0,0,0)、艦隊の前進方向を+Zローカル軸」としたスロット座標を返す。
// 実際の配置は Fleet 側でこの相対座標を艦隊の向き(ヘディング)で回転し、
// 艦隊の現在位置(旗艦の目標座標)を加算して使う。
// ============================================================

import { BALANCE } from '../data/balance.js';

// 陣形一覧(UI表示にも使う)
export const FORMATION_LIST = [
  { id: 'line_ahead',   name: '縦陣',   nameEn: 'Line Ahead' },
  { id: 'line_abreast', name: '横陣',   nameEn: 'Line Abreast' },
  { id: 'wedge',        name: '楔形',   nameEn: 'Wedge' },
  { id: 'circle',       name: '輪形陣', nameEn: 'Circle' },
  { id: 'scatter',      name: '散開陣', nameEn: 'Scatter' },
  { id: 'echelon',      name: '梯形',   nameEn: 'Echelon' },
];

const BASE_GAP = 110; // 標準間隔での艦間距離の基準値(u)

/**
 * 艦隊のスロット座標を計算する。
 * @param {string} formationId 陣形ID
 * @param {Array} ships Ship配列。各要素は { isFlagship, isCarrier, isSupport } を持つこと
 * @param {string} spacingLevel 'tight' | 'standard' | 'loose'
 * @returns {Map} ship -> {x, y, z} ローカル座標(旗艦原点, +Zが前進方向)
 */
export function computeFormationSlots(formationId, ships, spacingLevel = 'standard') {
  const slots = new Map();
  if (ships.length === 0) return slots; // 全滅・全艦分派中などスロット対象がいない場合

  const scale = BALANCE.FORMATION_SPACING[spacingLevel] ?? 1.0;
  const gap = BASE_GAP * scale;

  const flagship = ships.find((s) => s.isFlagship) || ships[0];
  const others = ships.filter((s) => s !== flagship);

  switch (formationId) {
    case 'line_ahead': {
      // 一列縦隊。旗艦が先頭(z=0)、以降は後方(-Z)に一列。
      slots.set(flagship, { x: 0, y: 0, z: 0 });
      others.forEach((s, i) => {
        slots.set(s, { x: 0, y: 0, z: -gap * (i + 1) });
      });
      break;
    }

    case 'line_abreast': {
      // 一列横隊。旗艦を中心に左右へ交互展開、全艦が同じZ(前方を向く)。
      slots.set(flagship, { x: 0, y: 0, z: 0 });
      others.forEach((s, i) => {
        const rank = Math.ceil((i + 1) / 2);
        const sign = i % 2 === 0 ? 1 : -1;
        slots.set(s, { x: sign * rank * gap, y: 0, z: 0 });
      });
      break;
    }

    case 'wedge': {
      // ▲型。旗艦が頂点(最前列)、以降は左右後方へ段々に広がる。
      slots.set(flagship, { x: 0, y: 0, z: 0 });
      others.forEach((s, i) => {
        const rank = Math.ceil((i + 1) / 2);
        const sign = i % 2 === 0 ? 1 : -1;
        slots.set(s, { x: sign * rank * gap * 0.8, y: 0, z: -rank * gap });
      });
      break;
    }

    case 'circle': {
      // 輪形陣。空母・補給艦を中心クラスタに、それ以外を周囲円形に配置。
      const center = others.filter((s) => s.isCarrier || s.isSupport);
      const escorts = others.filter((s) => !s.isCarrier && !s.isSupport);
      // 旗艦も護衛として円周に混ぜる(旗艦中心固定だと戦力集中しすぎるため)
      const ring = [flagship, ...escorts];
      const radius = gap * Math.max(1.5, ring.length * 0.35);
      ring.forEach((s, i) => {
        const angle = (Math.PI * 2 * i) / ring.length;
        slots.set(s, { x: Math.sin(angle) * radius, y: 0, z: Math.cos(angle) * radius });
      });
      center.forEach((s, i) => {
        const a = (Math.PI * 2 * i) / Math.max(1, center.length);
        const r = center.length > 1 ? gap * 0.4 : 0;
        slots.set(s, { x: Math.sin(a) * r, y: 0, z: Math.cos(a) * r });
      });
      // 旗艦の座標を上書きしてしまった場合に備え、旗艦分は必ずslotsに存在させる
      if (!slots.has(flagship)) slots.set(flagship, { x: 0, y: 0, z: radius });
      break;
    }

    case 'scatter': {
      // 散開陣。黄金角スパイラルで広く不規則に分散(範囲攻撃対策)。
      slots.set(flagship, { x: 0, y: 0, z: 0 });
      const GOLDEN = 137.5 * (Math.PI / 180);
      others.forEach((s, i) => {
        const idx = i + 1;
        const r = gap * 1.4 * Math.sqrt(idx);
        const a = idx * GOLDEN;
        slots.set(s, { x: Math.sin(a) * r, y: 0, z: Math.cos(a) * r - gap * 0.5 });
      });
      break;
    }

    case 'echelon': {
      // 梯形。右後方へ斜めに階段状展開。
      slots.set(flagship, { x: 0, y: 0, z: 0 });
      others.forEach((s, i) => {
        const rank = i + 1;
        slots.set(s, { x: rank * gap * 0.7, y: 0, z: -rank * gap * 0.85 });
      });
      break;
    }

    default:
      ships.forEach((s, i) => slots.set(s, { x: 0, y: 0, z: -gap * i }));
  }

  return slots;
}

export function getFormationBonus(formationId) {
  return BALANCE.FORMATION_BONUS[formationId] || {};
}
