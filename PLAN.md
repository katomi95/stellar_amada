# PLAN.md — STELLAR ARMADA

## 1. ファイル構成

```
index.html              importmap / canvas / HTML UI マークアップ
css/style.css           軍用HUD風スタイル
js/main.js              エントリポイント・ゲームループ・画面遷移(タイトル/ブリーフィング/戦闘/リザルト)
js/core/Clock.js        時間管理(ポーズ / 倍率 0.5x,1x,2x) 、dt供給
js/core/Input.js        キーボード・マウス入力の集約、コマンドキュー投入口
js/scene/Sky.js         星空Points・星雲スプライト・ガス惑星
js/scene/Camera.js      戦術カメラ(軌道/追従/シネマティック)、イージング
js/ships/ShipModel.js   艦種ごとのプリミティブメッシュ生成(ジオメトリのみ、状態を持たない)
js/ships/Ship.js        1隻の状態(HP/シールド/位置/命令/AI用フラグ)と毎フレーム更新
js/ships/ShipTypes.js   艦種パラメータテーブル(6種)
js/fleet/Fleet.js       艦隊(旗艦+僚艦の集合)、CP、命令キュー、陣形状態を保持
js/fleet/Formations.js  6陣形のスロット座標計算関数
js/fleet/Orders.js      10命令の定義・CP消費・遅延計算・効果適用
js/combat/Weapons.js    ビーム/実体弾/ミサイルの発射・弾体管理
js/combat/Damage.js     命中判定・ダメージ解決(シールド→装甲)
js/ai/EnemyAI.js        敵艦隊FSM(APPROACH/ENGAGE/FLANK/TURTLE/RETREAT)
js/fx/Effects.js        ビーム線・爆発・エンジングロー・被弾火花・シールド波紋の生成/寿命管理
js/ui/HUD.js            HTML/CSSオーバーレイの更新(戦力ゲージ, CP, 命令パネル, 陣形セレクタ, 戦闘ログ等)
js/ui/Radar.js          Canvas2Dレーダー描画
js/data/scenarios.js    3シナリオ定義
js/data/balance.js      マジックナンバー集約(命中式係数、CP回復、陣形補正など)
```

## 2. 主要クラスの責務

- **Clock**: `paused`, `timeScale`。`tick(realDt)` が `simDt` を返す。ポーズ中は0。倍率は1/2/3キーで切替。
- **Input**: マウスドラッグ(左=カメラ旋回, 右=艦隊方位/移動指示)、ホイールズーム、矢印パン、C/Space/Esc/1-3/QWERASDFGH をイベント化して `main.js` のハンドラに渡す。
- **Camera**: 3モード(TACTICAL俯瞰 / FLAGSHIP追従 / CINEMATIC)。目標位置・注視点へ毎フレーム lerp。
- **ShipModel**: `createShipMesh(typeId, isPlayer)` → Group を返す純関数的ファクトリ。
- **Ship**: 位置・速度・向き・HP/シールド・現在命令・スロット追従目標・被弾タイマー・分派フラグを保持。`update(dt, fleet)` で移動/回復/砲撃要求を行う。
- **ShipTypes**: 6艦種の定数テーブル+武装構成。
- **Fleet**: `ships[]`, `flagship`, CP, 現在陣形/間隔, 陣形遷移進捗, 命令キュー(遅延実行待ちのタイムスタンプ付き命令)。`update(dt)` で命令消化・陣形スロット再計算。
- **Formations**: `getSlots(formationId, shipCount, spacing)` → 旗艦原点からの相対座標配列。艦隊の向きで回転。
- **Orders**: 命令テーブル(キー, CP, 効果関数, 持続時間)。`issue(order, fleet, target)` が遅延つきで各艦にディスパッチ。
- **Weapons**: 武装定義(ビーム/実体弾/ミサイル)ごとの発射処理、弾体オブジェクトプール。
- **Damage**: `resolveHit(attacker, target, weapon)` で命中率式→ダメージ式→ログ出力。
- **EnemyAI**: 2〜4秒毎に評価し、FleetのOrdersを自軍と同じ経路で発行(遅延も同様に適用)。
- **Effects**: 生成した粒子/線を配列で保持し、寿命が尽きたら破棄。`update(dt)`。
- **HUD/Radar**: DOM要素とCanvasへ、ゲーム状態のスナップショットを毎フレーム反映するだけ(状態を持たない)。

## 3. データフロー

```
[Input] --(キー/マウスイベント)--> [main.js ハンドラ]
   → 選択中ターゲット/対象艦隊を解決
   → Orders.issue(orderType, sourceFleet, target) を呼ぶ
        → CP消費チェック
        → 対象各艦について 遅延 = 0.4 + dist/2500 (旗艦0.2, ジャミング+1.5, 士気+50%) を計算
        → Fleet.orderQueue に {ship, order, executeAt} を積む
        → ポーズ中でも積める(executeAtはsimTime基準なので再開後に消化)

[Clock.tick] --simDt--> [main.js update]
   → Fleet.update(simDt): orderQueueから executeAt<=simTime のものを実行しship.currentOrderへ反映
   → Ship.update(simDt): currentOrderに応じた目標速度/旋回を計算、Formations基準スロットへ追従
   → Weapons: 各艦が射程内目標があればdt蓄積で発射、Damage.resolveHitを呼ぶ
   → Damage: シールド/装甲を減算、Effects.spawnHit/spawnShieldRipple等を呼ぶ、HUD戦闘ログに追加
   → EnemyAI.update: FSM評価しOrders.issueを敵艦隊に対して呼ぶ(同じ命令パイプライン)
   → Effects.update(simDt): ビーム/弾/爆発の寿命更新

[main.js render]
   → Camera.update(realDt) (カメラは常時イージング、ポーズ中も可)
   → HUD.render(state), Radar.render(state)
   → renderer.render(scene, camera)
```

状態の単一の真実源は `Fleet`/`Ship` インスタンス群。HUD/Radar/Effectsは毎フレーム読むだけで書き戻さない(選択状態など一部UIローカル状態を除く)。

## 4. 実装順序

フェーズ1(骨格)→2(艦隊/陣形)→3(戦闘)→4(指揮/UI)→5(AI/シナリオ/仕上げ)の順で、各終わりに動作確認する。
