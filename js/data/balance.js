// ============================================================
// balance.js — ゲーム全体のマジックナンバーを集約する設定オブジェクト
// バランス調整はまずこのファイルの数値をいじることから始める。
// ============================================================

export const BALANCE = {
  // --- 空間 -------------------------------------------------
  MAP_HALF_X: 3000,          // マップは 6000 x 6000 (XZ)
  MAP_HALF_Z: 3000,
  ALTITUDE_MIN: -200,        // Y軸(高度)の可動範囲
  ALTITUDE_MAX: 200,

  // --- 指揮ポイント(CP) -------------------------------------
  CP_MAX: 10,
  CP_REGEN_PER_SEC: 0.8,
  CP_REGEN_HALVED_FACTOR: 0.5,   // 旗艦喪失時の回復半減

  // --- 命令遅延 ----------------------------------------------
  ORDER_DELAY_BASE: 0.4,
  ORDER_DELAY_PER_DIST: 1 / 2500, // 遅延 = BASE + 距離/2500
  ORDER_DELAY_FLAGSHIP_FIXED: 0.2,
  ORDER_DELAY_JAMMING_BONUS: 1.5,
  ORDER_DELAY_FLAGSHIP_LOST_MULT: 2.0,
  ORDER_DELAY_MORALE_LOW_MULT: 1.5,

  // --- 士気 ----------------------------------------------------
  MORALE_LOW_THRESHOLD: 0.4,     // 残存率がこれを切ると士気低下
  MORALE_LOW_ACCURACY_MULT: 0.85,
  MORALE_LOW_DELAY_MULT: 1.5,
  MORALE_RECOVER_ON_FOCUS_SUCCESS: true,

  // --- シールド -------------------------------------------------
  SHIELD_REGEN_DELAY: 6.0,       // 被弾からこの秒数無傷で回復開始

  // --- 撃沈演出 -------------------------------------------------
  DEATH_EXPLOSION_DURATION: 2.5,

  // --- 陣形 -------------------------------------------------
  FORMATION_TRANSITION_SPEED: 0.6, // スロット到達とみなす際の速度係数
  FORMATION_SPACING: {
    tight: 0.6,
    standard: 1.0,
    loose: 1.8,
  },
  FORMATION_BONUS: {
    line_ahead:   { speedMult: 1.2, sideDamageTakenMult: 1.15 },
    line_abreast: { forwardDamageMult: 1.25, speedMult: 0.9 },
    wedge:        { incomingHitChanceMult: 0.8, damageMult: 0.9 },
    circle:       { centerDamageTakenMult: 0.6, damageMult: 0.8 },
    scatter:      { aoeDamageMult: 0.5, damageMult: 0.75, noFocusFire: true },
    echelon:      { flankDamageMult: 1.2, frontDamageTakenMult: 1.1 },
  },

  // --- 命令(Orders) ----------------------------------------
  ORDER_CP_COST: {
    advance: 1,
    focus_fire: 3,
    free_fire: 1,
    defensive: 2,
    charge: 4,
    withdraw: 2,
    evasive: 2,
    launch: 3,
    detach: 3,
    regroup: 2,
  },
  EVASIVE_DURATION: 20,
  ORDER_EFFECTS: {
    focus_fire: { damageMult: 1.3 },
    defensive:  { shieldRegenMult: 3.0, damageMult: 0.6 },
    charge:     { accuracyMult: 0.75, incomingHitChanceMult: 1.2, closeRangeDamageMult: 1.5 },
    withdraw:   { evasionBonus: 0.3 },
    evasive:    { incomingHitChanceMult: 0.65, damageMult: 0.7 },
  },

  // --- 命中判定 -------------------------------------------------
  HIT_RANGE_FALLOFF_NEAR: 1.0,   // 射程50%以内
  HIT_RANGE_FALLOFF_FAR: 0.6,    // 射程端
  FLANK_DAMAGE_BONUS: 1.25,      // 側面・後方からの命中ダメージ+25%
  FLANK_ANGLE_DEG: 60,           // この角度以上を側面/後方とみなす

  // --- 武装属性補正 -----------------------------------------
  WEAPON_MODIFIERS: {
    beam:      { shieldMult: 1.3, armorMult: 0.8, baseAccuracy: 0.92, speed: Infinity },
    kinetic:   { shieldMult: 0.8, armorMult: 1.4, baseAccuracy: 0.75, speed: 900 },
    missile:   { shieldMult: 1.0, armorMult: 1.0, baseAccuracy: 0.85, speed: 400 },
  },
  // 武装ごとの発射間隔(秒)。ダメージ量はDPS/門数×この間隔で逆算する。
  WEAPON_FIRE_INTERVAL: {
    beam: 0.8,
    kinetic: 1.4,
    missile: 2.6,
  },
  MISSILE_AA_INTERCEPT_CHANCE_PER_SEC: 0.002, // 対空値1あたりの毎秒迎撃確率係数
  HEAVILY_DAMAGED_ARMOR_RATIO: 0.3, // これを下回ると「大破」ログを出す

  // --- 空母 / 艦載機 ---------------------------------------
  CARRIER_MAX_SQUADRONS: 3,
  SQUADRON_SIZE: 6,
  SQUADRON_CYCLE_SEC: 90,       // 発艦→帰艦→再出撃可能まで
  SQUADRON_SPEED: 260,
  SQUADRON_TORPEDO_DAMAGE: 260,
  SQUADRON_AA_KILL_CHANCE_PER_SEC: 0.02, // 対空値1あたりの毎秒撃墜確率係数

  // --- 補給艦 ---------------------------------------------
  SUPPORT_HEAL_RADIUS: 400,
  SUPPORT_HEAL_MULT: 2.0,

  // --- 索敵 / レーダー --------------------------------------
  RADAR_RANGE_DISPLAY: 3200,

  // --- AI ------------------------------------------------
  AI_DIFFICULTY: {
    easy:   { evalInterval: 4.0, accuracyMult: 0.85, maxConcurrentOrders: 1 },
    normal: { evalInterval: 3.0, accuracyMult: 1.0,  maxConcurrentOrders: 2 },
    hard:   { evalInterval: 2.0, accuracyMult: 1.12, maxConcurrentOrders: 3 },
  },

  // --- カメラ ---------------------------------------------
  CAMERA_ZOOM_MIN: 200,
  CAMERA_ZOOM_MAX: 4000,
  CAMERA_EASE: 4.0,             // lerp係数(高いほど速く追従)
  SHIP_ICON_DISTANCE: 900,      // これ以上ズームアウトしたらアイコン表示

  // --- 時間倍率 --------------------------------------------
  TIME_SCALES: [0.5, 1, 2],
};
