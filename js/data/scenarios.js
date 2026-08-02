// ============================================================
// scenarios.js — ステージ定義
// 各シナリオは自軍/敵軍の編成と初期配置、特殊ルール(挟撃・ジャミング・固定砲台)を持つ。
// ============================================================

export const SCENARIOS = [
  {
    id: 'patrol',
    name: '哨戒遭遇戦',
    nameEn: 'Patrol Encounter',
    description: 'チュートリアル任務。哨戒中の自艦隊が敵の巡邏艦隊と遭遇した。陣形と命令の基本を確認せよ。',
    playerComposition: ['flagship', 'battleship', 'cruiser', 'cruiser', 'destroyer', 'destroyer'],
    enemyComposition: ['flagship', 'battleship', 'cruiser', 'destroyer', 'destroyer'],
    playerStart: { x: 0, z: -1800 },
    enemyStart: { x: 0, z: 1800 },
    conditionsText: '勝利: 敵旗艦を撃沈する ／ 敗北: 自軍の戦闘可能艦が0になる',
    pincer: false,
    jamming: false,
    fortress: false,
  },
  {
    id: 'pincer',
    name: '二正面',
    nameEn: 'Two-Front Assault',
    description: '敵艦隊が二手に分かれ、正面と側面から同時に襲いかかってくる。単艦分派で戦線を分割し、各個撃破を狙え。',
    playerComposition: ['flagship', 'battleship', 'battleship', 'cruiser', 'cruiser', 'destroyer', 'destroyer', 'support'],
    enemyComposition: ['flagship', 'battleship', 'cruiser', 'cruiser', 'destroyer', 'destroyer'],
    playerStart: { x: 0, z: -1800 },
    enemyStart: { x: 0, z: 1800 },
    conditionsText: '勝利: 敵旗艦を撃沈する ／ 敗北: 自軍の戦闘可能艦が0になる',
    pincer: true, // 敵の一部を側面(+X側)から個別侵攻させる
    jamming: true,
    fortress: false,
  },
  {
    id: 'fortress',
    name: '要塞攻略',
    nameEn: 'Fortress Assault',
    description: '敵旗艦は複数の固定砲台に守られた要塞泊地に停泊している。空母の艦載機で外郭の砲台を削り、突破口を開け。',
    playerComposition: ['flagship', 'battleship', 'cruiser', 'cruiser', 'destroyer', 'destroyer', 'carrier', 'support'],
    enemyComposition: ['flagship', 'battleship', 'battleship', 'battleship', 'battleship'],
    playerStart: { x: 0, z: -2200 },
    enemyStart: { x: 0, z: 1600 },
    conditionsText: '勝利: 敵旗艦を撃沈する ／ 敗北: 自軍の戦闘可能艦が0になる',
    pincer: false,
    jamming: false,
    fortress: true, // 旗艦以外の敵(固定砲台)はその場から動かない
  },
];

export function getScenario(id) {
  return SCENARIOS.find((s) => s.id === id) || SCENARIOS[0];
}
