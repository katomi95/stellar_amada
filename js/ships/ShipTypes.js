// ============================================================
// ShipTypes.js — 艦種ごとのパラメータ定義テーブル
// 数値は初期バランス案。js/data/balance.js と合わせて調整すること。
// ============================================================

// 武装構成: { type: 'beam'|'kinetic'|'missile', count, dpsShare }
// dpsShare は主砲DPSをその武装の門数で按分するための比率(合計1になるようにする)

export const SHIP_TYPES = {
  flagship: {
    id: 'flagship',
    name: '旗艦',
    nameEn: 'Flagship',
    armorHP: 4000,
    shieldHP: 2500,
    shieldRegenPerSec: 40,
    maxSpeed: 55,
    turnRate: 0.25,
    weaponRange: 900,
    mainDPS: 130,
    aaValue: 60,
    sensorRange: 2400,
    length: 120,
    weapons: [
      { type: 'beam', count: 4, dpsShare: 0.4 },
      { type: 'kinetic', count: 2, dpsShare: 0.35 },
      { type: 'missile', count: 2, dpsShare: 0.25 },
    ],
  },
  battleship: {
    id: 'battleship',
    name: '戦艦',
    nameEn: 'Battleship',
    armorHP: 3600,
    shieldHP: 1800,
    shieldRegenPerSec: 25,
    maxSpeed: 45,
    turnRate: 0.18,
    weaponRange: 1100,
    mainDPS: 180,
    aaValue: 30,
    sensorRange: 1400,
    length: 100,
    weapons: [
      { type: 'kinetic', count: 3, dpsShare: 0.65 },
      { type: 'missile', count: 2, dpsShare: 0.35 },
    ],
  },
  cruiser: {
    id: 'cruiser',
    name: '巡洋艦',
    nameEn: 'Cruiser',
    armorHP: 1800,
    shieldHP: 1200,
    shieldRegenPerSec: 30,
    maxSpeed: 75,
    turnRate: 0.40,
    weaponRange: 750,
    mainDPS: 95,
    aaValue: 55,
    sensorRange: 1800,
    length: 60,
    weapons: [
      { type: 'beam', count: 4, dpsShare: 1.0 },
    ],
  },
  destroyer: {
    id: 'destroyer',
    name: '駆逐艦',
    nameEn: 'Destroyer',
    armorHP: 700,
    shieldHP: 450,
    shieldRegenPerSec: 20,
    maxSpeed: 110,
    turnRate: 0.75,
    weaponRange: 500,
    mainDPS: 55,
    aaValue: 40,
    sensorRange: 1600,
    length: 32,
    weapons: [
      { type: 'beam', count: 2, dpsShare: 0.6 },
      { type: 'missile', count: 1, dpsShare: 0.4 },
    ],
  },
  carrier: {
    id: 'carrier',
    name: '空母',
    nameEn: 'Carrier',
    armorHP: 2200,
    shieldHP: 900,
    shieldRegenPerSec: 20,
    maxSpeed: 50,
    turnRate: 0.20,
    weaponRange: 300,
    mainDPS: 20,
    aaValue: 70,
    sensorRange: 2600,
    length: 110,
    weapons: [
      { type: 'beam', count: 2, dpsShare: 1.0 },
    ],
    isCarrier: true,
  },
  support: {
    id: 'support',
    name: '補給艦',
    nameEn: 'Support',
    armorHP: 1200,
    shieldHP: 700,
    shieldRegenPerSec: 25,
    maxSpeed: 60,
    turnRate: 0.30,
    weaponRange: 200,
    mainDPS: 10,
    aaValue: 45,
    sensorRange: 1200,
    length: 70,
    weapons: [
      { type: 'beam', count: 1, dpsShare: 1.0 },
    ],
    isSupport: true,
  },
};

export function getShipType(id) {
  const t = SHIP_TYPES[id];
  if (!t) throw new Error(`未知の艦種: ${id}`);
  return t;
}
