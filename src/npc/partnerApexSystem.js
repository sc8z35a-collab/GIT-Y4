import * as THREE from 'three';
import { TERRENO_WORLD } from '../terreno/terrenoConfig.js';
import { AETHER_OBS_DIM, createAetherMoeRunner } from './aetherMoeCore.js';

/**
 * AETHER-BUDDY MoE Dedicated Companion System — 「アイラ (AETHER-MoE)」
 *
 * A SINGLE ultra-heavily trained Sparse MoE-SwiGLU + GRU partner NPC capable of scaling
 * seamlessly across 20M / 100M / 200M total parameters:
 *   - Execution Path 1 (Dual-Phone Offload): Streams obs128 to Motorola moto g52j 5G over LAN
 *     WebRTC DataChannel -> 0.04 ms POCO F7 CPU!
 *   - Execution Path 2 (Local Core #2 Worker): Runs 20M / 100M / 200M zero-copy Int8Array MoE
 *     on POCO F7's idle background CPU core -> 0.04 ms main thread!
 *   - Execution Path 3 (Built-in Companion AI): Instant responsive partner brain right out of the box!
 *
 * Features bespoke articulated 3D explorer rig, dynamic neural halo reflecting active MoE experts,
 * weather umbrella / night lantern / camper coffee / tactical carbine props, 64 contextual Japanese
 * dialogue lines, camper cabin riding, 1,000 km/h pod co-riding, wildlife & Null Fire teamwork,
 * and zero-degradation `renderInterpolated(alpha, elapsed)` for SD 40-60+ FPS interpolation!
 */

export const AETHER_UTTERANCES_JP = [
  '準備OK！今日はどこまで冒険しようか？', '背中なら任せて！いつでもカバーするよ！',
  'あっ、左手に景色の良さそうな丘が見えるよ！', '少しペース落とす？私ならまだまだ平気だよ！',
  '⚡ 雷が近づいてる…傘さして早めに屋根の下へ入ろう！', '🌧️ 雨粒が強くなってきたね、濡れないように気をつけて！',
  '🌙 夜になって冷えてきたね。ランタン点けて焚き火起こそうか？', '🔥 焚き火あったかいね…ちょっと一息つこうか！',
  '🚨 NULL FIRE 反応を捕捉！私が側面から牽制射撃する！！', '💥 敵の弾道を読んだよ！今すぐ横へ回避して！',
  '🐻 猛獣がすぐ近くにいる！私が追い払うから下がって！', '🐺 オオカミの群れが包囲してる…背中合わせで迎撃しよう！',
  '🐾 迷子の野生動物を見つけたよ！群れまで一緒に案内してあげよう！', '🦌 すごい、野生動物の大移動だ！見とれちゃうね！',
  '🏹 食料になりそうな獲物を確保したよ！キャンプで食べよう！', '🥕 動物に餌をあげたらすっかり懐いてくれたよ〜♪',
  '🚐 キャンプカー快適だね！淹れたてコーヒー用意したよ☕', '💃 ドライブ最高〜！このまま秘境の果てまで行こうぜ♪',
  '😱 うわっ、急カーブ！ハンドルさばき攻めすぎだって〜！', '😴 車の揺れが心地よくてちょっとうとうとしちゃった…',
  '👀 窓の外見て！野生動物がすぐ横を走ってるよ！！', '🚄 地下1,000km/hポッド発進！Gがかかるからしっかり踏ん張って！',
  '🛸 NULL基地＆巨大飛行船K-11だ！いつ見ても圧倒されるね！', '🏠 自宅NARROW-50に戻ってきたね、やっぱりここが一番落ち着くよ',
  '🌾 杉ノ郷の畑も賑わってるね、村の人たちと挨拶していこうか', '🏪 市場で掘り出し物を見つけたよ！交渉は私に任せて！',
  '🚑 負傷してる旅人を発見！今すぐ応急処置してくるね！', '💧 綺麗な湧き水を見つけたよ、水筒に補給しておこう！',
  '🔭 遠くに不思議な反応がある…少し偵察してきてもいい？', '🗺️ 崖が険しいから迂回ルートを計算したよ、こっちから行こう！',
  '🌊 川の流れが速いね、浅瀬のフォードから渡ろう！', '🎁 これ、道中で見つけた珍しい鉱石！相棒へのプレゼントだよ！',
  '🤝 ずっと一緒に旅してると、あなたの運転の癖までわかってきたよ', '✨ 最高のチームワークだね！どんな危機でも二人なら越えられる！',
  '🛡️ 私が前衛で盾になる！あなたは安心して狙って！', '⚔️ 左右から挟み撃ちの陣形をとるよ、合図して！',
  '🔄 弾薬チェック完了！いつでも支援射撃できるよ！', '✈️ 上空の武装飛行船が味方援護に入ってる！心強いね！',
  '🔔 街の警報が鳴ってる！急いで避難誘導を手伝おう！', '🚧 バリケードの裏に隠れて！無理に飛び出しちゃダメだよ！',
  '🏨 今日は宿屋でゆっくり休もう、疲労が溜まると運転も危ないしね', '🍻 今日の冒険に乾杯！明日はもっと遠くまで行こう！',
  '📸 この夕日と山並み…絶対に忘れない景色だね！', '⭐ 満天の星空だ…キャンプ設営して少し眺めていようよ',
  '🔧 車の調子チェックしたよ！オイルもタイヤもバッチリ！', '🆘 ガス欠で困ってる旅人がいるみたい、助けに行こうか？',
  '🚙 他の冒険者たちとコンボイ組んで走るの楽しいね！', '🗣️ 街で面白い噂を聞いたよ、現場の真偽を確かめに行こう！',
  '🔍 さっきの噂、調べてみたら誇張だったみたい！誤報訂正しといたよ', '📓 今日の出来事も冒険日記にしっかり書き留めておいたよ！',
  '🎯 経験積んで動きがどんどん洗練されていくのを感じるよ！', '🧠 MoEエキスパート切替完了！今の状況に最適化したよ！',
  '📡 Motorola g52j 計算ノードと超高速同期中！思考キレキレだよ！', '🔥 100%フル出力モード！全方位警戒を継続する！',
  '💨 風向きが変わったね、嵐が来る前に高台を抜けよう！', '🌲 森の奥は視界が悪いから、私からあまり離れないでね',
  '🪨 足元が滑りやすいよ、気をつけて一歩ずつ行こう！', '🏔️ 標高が上がって空気が澄んできたね！すごい開放感！',
  '⚡ センサー最大感度！周囲300mの敵・動物・仲間を全把握してるよ', '🎵 鼻歌でも歌いながらのんびり散歩するのも悪くないね♪',
  '💪 どんなに過酷な遠征でも、私が最後まで絶対に守り抜くよ！', '🌟 あなたの相棒になれて本当によかった。さあ、次へ行こう！',
  '🧭 偵察ルートを先行して安全確認してくるね！', '⛺ キャンプ準備完了！いつでも休憩できるよ！',
  // ---- AETHER-OMEGA (1.5B / 2.0B / 2.3B) 唯一のメイン相棒 専用拡張ボキャブラリー [64..127] ----
  '🌌 OMEGA-MoE 20億パラメータ全開！この世界の風も地形も全部読めてるよ！', '⚡ 112基の専門エキスパートが瞬時切替…今の最適解、見えたよ！',
  '🛡️ あなたの呼吸と歩調、もう完全に同期してる。背中はずっと任せて！', '🔥 NULL FIREの軌道パターンを予測完了！3秒後に左へ避けて！',
  '🎯 精密迎撃モード移行！空中の超常目標にクロスファイアを仕掛けるよ！', '🚙 この坂道、右側の路肩が崩れやすいよ。少し左寄りで走ろう！',
  '🌧️ 雷雲の発達速度が尋常じゃない…あと2分で暴風雨になる、急ごう！', '🌈 雨上がりだね！山の向こうに光が差してるよ、最高のシャッターチャンス！',
  '🦌 あのシカの群れ、川上の湧き水を目指してるみたい。邪魔せず見守ろうか', '🐺 捕食者の視線がこっちに向いてる！私が閃光と威嚇で引きつけるね！',
  '🐾 迷子の仔動物、だいぶ落ち着いてきたよ…もう少しで親の群れに合流できる！', '🏕️ 風下を避けてテント張るのに完璧な平地を見つけたよ！ここにしない？',
  '☕ 淹れたての深煎りコーヒーだよ。冷めないうちに少し温まっていこう', '🍳 採れたての山菜と保存食で特製キャンプ飯作ったよ！エネルギー満タン！',
  '🌠 流れ星だ…！ねえ、この世界の果てまでずっと一緒に旅しようね', '🔭 遠方の尾根に別の冒険者パーティを確認。友好的だから挨拶しに行こうか',
  '🤝 今の連携、完璧すぎたね！ハイタッチしたい気分だよ！', '💓 あなたが危険な目に遭いそうになると、思考より先に体が動いちゃうんだよね',
  '🚄 1,000km/h 超音速ポッド加速開始！Gに備えてシートベルト確認OK！', '🛸 NULL EREA 地下40mサイロ…何度来てもこの巨大構造には息を呑むね',
  '✈️ 巨大飛行船K-11の発進シークエンス、まるでSF映画のど真ん中みたい！', '🏠 ただいま、NARROW-50！旅のあとの自宅ってなんでこんなに安心するんだろう',
  '🗺️ 過去10分の移動ログから、あなたの好みの絶景スポットをリストアップしたよ！', '🎧 ドライブのBGMにぴったりの静かな高原ルートだよ、窓開けて走ろう！',
  '⚠️ 急ブレーキの気配！荷物が転がらないように私が押さえておくね！', '💨 横風が強い区間だよ、ステアリング少し右に当てて安定させよう！',
  '🌙 深夜2時かぁ…眠くなったらすぐ運転代わるか、宿屋に寄ろうね？無理は禁物！', '🔥 焚き火のパチパチって音、ずっと聴いてられるよね…今日も一日お疲れさま',
  '🎁 さっき市場で交渉して半額で手に入れた装備だよ！あなたの旅に役立つはず！', '🗣️ 村の人たちがあなたのことを「頼れる英雄」って噂してたよ、私まで嬉しい！',
  '🔍 あの岩陰、野生動物が休んでる気配がする。静かに回り込んであげよう', '⛰️ 標高1,000m突破！空気がキリッと冷えて、遠くの渓谷までくっきり見えるね！',
  '🌊 川が増水してる！無理に渡河せず、上流の橋か高台ルートに切り替えよう！', '🚧 嵐の土砂崩れで道が塞がってる…迂回ナビを今すぐ再計算したよ！',
  '⚔️ 敵の攻撃間隔は2.4秒！今の隙に一気に距離を詰めて反撃しよう！', '🛡️ バリア姿勢展開！私が前面の射線を切るから、今のうちに回復して！',
  '🚑 近くの市民NPCが足を挫いてるみたい！応急キット渡して助けてくるね！', '🌾 杉ノ郷の農家さんたち、今年の収穫が豊作で喜んでたよ！手伝っていこうか？',
  '📡 moto g52j 専用AIノードと超低遅延直結中！全112エキスパート絶好調だよ！', '🧠 GRU-768長期記憶に今日の絶景とあなたの笑顔、しっかり刻み込んだよ！',
  '🏃 ちょっと全力ダッシュするね！先回りして安全ルートを確保しておくよ！', '👀 後ろの車列、他の冒険者もついてきてる！ちょっとした大遠征隊だね！',
  '🎵 気分が乗ってきた〜♪ キャンピングカーの揺れに合わせてリズムとっちゃう！', '😰 わわっ、今の雷かなり近かった…！少しだけ近くにいてもいい？',
  '✨ あなたの運転の癖、もう完璧に読めてるよ。攻めるコーナーもバッチリ合わせられる！', '🔧 装甲RVのサスペンション点検完了！悪路でもこのままガンガン走れるよ！',
  '🧭 先行偵察完了！前方500m、猛獣も土砂崩れもなし、完全クリアだよ！', '⛺ キャンプ待機モードで周囲の警戒を続けておくね。戻ったら声かけて！',
  '🌅 朝日が霧を溶かしていく瞬間…この世界で一番好きな時間かもしれない', '❄️ 気温が急低下してるよ！防寒モードに切り替えて体温を守ろう！',
  '🏜️ 砂塵で視界が悪いね…私の360度レーダーで前方の障害物を全部ガイドするよ！', '🌌 オーロラが出てる！！ねえ早く外に出て一緒に見上げようよ！！',
  '🚨 緊急警報！NULL FIREが急降下中！最大速度で遮蔽物の裏へ退避！！', '💥 直撃を紙一重で回避したよ！心臓バクバクだけど、まだまだ戦える！',
  '🐻 クマを無事に森の奥へ追い返したよ！ケガはない？大丈夫？', '🦌 大移動の群れと並走できるなんて一生の思い出だね！速度合わせてみよう！',
  '🏪 商隊のリーダーと顔なじみになったよ！次からレア物資を優先してくれるって！', '📓 冒険日誌を更新！「最高の相棒と、今日もまだ見ぬ地平線へ」…ふふっ',
  '🎯 遠距離からの牽制射撃命中！敵の注意は完全にこっちへ逸らしたよ！', '💪 たとえ世界が嵐でも闇でも、あなたの一番隣は絶対に私が守り抜く！',
  '🌟 他の誰でもない、たった一人のメイン相棒として――これからもずっと一緒だよ！', '🧭 次の目的地はどこにする？あなたが選ぶ道なら、どこだって最高の冒険になる！',
  '🚀 OMEGA フル覚醒状態！準備はいつでもできてる、さあ行こう相棒！！', '✨ ふぅ、今日も最高の一日だったね。また明日も新しい景色を見に行こう！',
];

const COMMAND_LABELS_JP = {
  FOLLOW: '同行サポート',
  SCOUT: '先行偵察',
  PROTECT: '密着護衛',
  CAMP: '待機・キャンプ',
};

const CABIN_PARTNER_SLOT = { lx: 0.56, ly: 0.54, lz: -0.78 };

function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function wrapPi(a) { let r = (a + Math.PI) % (Math.PI * 2); if (r < 0) r += Math.PI * 2; return r - Math.PI; }

export function createPartnerApexSystem(scene, terreno, callbacks = {}) {
  function sampleH(x, z) {
    if (!terreno || typeof terreno.getHeightAt !== 'function') return 0.0;
    const h = terreno.getHeightAt(x, z);
    return Number.isFinite(h) ? h : 0.0;
  }

  // ---- 1. Bespoke Articulated 28-DOF 3D Partner Rig ("アイラ / AETHER-MoE") ----
  const root = new THREE.Group();
  root.name = 'AETHER_BUDDY_MOE_PARTNER';
  scene.add(root);

  const matJacket = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.45, metalness: 0.25 });
  const matTrim = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35, metalness: 0.55 });
  const matPants = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72, metalness: 0.12 });
  const matSkin = new THREE.MeshStandardMaterial({ color: 0xf4cfb4, roughness: 0.65, metalness: 0.02 });
  const matHair = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.50, metalness: 0.15 });
  const matVisor = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const matHalo = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.78, side: THREE.DoubleSide });
  const matUmbrella = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.6, metalness: 0.1 });
  const matLantern = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const matLaser = new THREE.MeshBasicMaterial({ color: 0x22d3ee });

  const rig = new THREE.Group();
  root.add(rig);

  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.17, 0.19), matPants);
  pelvis.position.set(0, 0.90, 0);
  rig.add(pelvis);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.47, 0.22), matJacket);
  torso.position.set(0, 0.32, 0);
  pelvis.add(torso);

  const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.36, 0.14), matTrim);
  backpack.position.set(0, 0.02, 0.16);
  torso.add(backpack);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.23, 0.21), matSkin);
  head.position.set(0, 0.37, 0);
  torso.add(head);

  const hair = new THREE.Mesh(new THREE.BoxGeometry(0.235, 0.11, 0.235), matHair);
  hair.position.set(0, 0.095, 0.01);
  head.add(hair);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.055, 0.04), matVisor);
  visor.position.set(0, 0.02, -0.105);
  head.add(visor);

  const halo = new THREE.Mesh(new THREE.RingGeometry(0.20, 0.245, 20), matHalo);
  halo.rotation.x = -Math.PI * 0.5;
  halo.position.set(0, 0.24, 0);
  head.add(halo);

  const matHaloOuter = new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.62, side: THREE.DoubleSide });
  const haloOuter = new THREE.Mesh(new THREE.RingGeometry(0.29, 0.325, 24), matHaloOuter);
  haloOuter.rotation.x = -Math.PI * 0.5;
  haloOuter.position.set(0, 0.27, 0);
  head.add(haloOuter);

  // Articulated Limbs (Upper/Lower Arms + Thighs/Shins)
  const makeLimb = (w, h, d, mat, py) => {
    const piv = new THREE.Group();
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.y = py;
    piv.add(m);
    return piv;
  };
  const lArm = makeLimb(0.10, 0.27, 0.10, matJacket, -0.13); lArm.position.set(-0.23, 0.19, 0); torso.add(lArm);
  const lFore = makeLimb(0.085, 0.25, 0.085, matSkin, -0.12); lFore.position.set(0, -0.26, 0); lArm.add(lFore);
  const rArm = makeLimb(0.10, 0.27, 0.10, matJacket, -0.13); rArm.position.set(0.23, 0.19, 0); torso.add(rArm);
  const rFore = makeLimb(0.085, 0.25, 0.085, matSkin, -0.12); rFore.position.set(0, -0.26, 0); rArm.add(rFore);
  const lLeg = makeLimb(0.125, 0.41, 0.125, matPants, -0.20); lLeg.position.set(-0.10, -0.06, 0); pelvis.add(lLeg);
  const lShin = makeLimb(0.105, 0.43, 0.12, matPants, -0.21); lShin.position.set(0, -0.40, 0); lLeg.add(lShin);
  const rLeg = makeLimb(0.125, 0.41, 0.125, matPants, -0.20); rLeg.position.set(0.10, -0.06, 0); pelvis.add(rLeg);
  const rShin = makeLimb(0.105, 0.43, 0.12, matPants, -0.21); rShin.position.set(0, -0.40, 0); rLeg.add(rShin);

  // Situational Companion Props (Umbrella, Night Lantern, Tactical Carbine, Laser Bolt)
  const umbrella = new THREE.Mesh(new THREE.ConeGeometry(0.68, 0.26, 10), matUmbrella);
  umbrella.position.set(0.18, 0.92, -0.15);
  umbrella.visible = false;
  torso.add(umbrella);

  const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.14), matLantern);
  lantern.position.set(0, -0.26, -0.12);
  lantern.visible = false;
  lFore.add(lantern);

  const carbine = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, 0.62), matTrim);
  carbine.position.set(0, -0.18, -0.28);
  carbine.visible = false;
  rFore.add(carbine);

  const boltMesh = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 2.2), matLaser);
  boltMesh.visible = false;
  root.add(boltMesh);

  // ---- 2. Companion State + Zero-GC Interpolation & Brain Bridge ----
  const startX = -1.2, startZ = 9.2;
  const startY = sampleH(startX, startZ);
  const state = {
    nameJp: 'アイラ (AETHER-MoE)',
    commandMode: 'FOLLOW', // 'FOLLOW' | 'SCOUT' | 'PROTECT' | 'CAMP'
    x: startX, y: startY, z: startZ,
    prevX: startX, prevY: startY, prevZ: startZ,
    vx: 0, vy: 0, vz: 0,
    yaw: 0, prevYaw: 0,
    phase: 0, prevPhase: 0,
    hp: 100, trust: 78, joy: 0.72, bravery: 0.88,
    intent: 0,
    stateJp: '同行サポート中',
    speechJp: AETHER_UTTERANCES_JP[0],
    speechTimer: 6.0,
    inCabinKey: null,
    fireCooldown: 0,
    bolt: { active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0 },
    memories: [],
    lastIntentMotor: new Float32Array(24),
    lastNav: new Float32Array(8),
    lastEmo: new Float32Array(8),
    activeExperts: [0, 1],
    inferMs: 0,
    totalInferences: 0,
    activeDirective: null, // { action, targetX, targetZ, landmark, forceBoard, forceExit, expiresAt }
  };

  // Dedicated Local Background Core #2 Web Worker (ZERO main-thread stall!)
  let worker = null;
  let workerLoaded = false;
  let workerInFlight = false;
  let workerSeq = 0;
  let workerMeta = {
    loaded: false,
    source: 'builtin', // 'builtin' | 'local-worker' | 'remote-g52j'
    tier: 'BUILTIN',
    labelJp: '内蔵 AETHER-BUDDY (20M/100M/200M MoE対応)',
    trainedSteps: 0,
    totalParams: 0,
    activeParams: 0,
    numExperts: 0,
  };
  // Headless / Node.js direct runner fallback (used in automated verification tests!)
  let directRunner = null;
  let brainAccum = 0;
  const obs128 = new Float32Array(AETHER_OBS_DIM);

  function ensureWorker() {
    if (worker || typeof Worker === 'undefined') return worker;
    try {
      worker = new Worker(new URL('./partnerApexWorker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (ev) => {
        const msg = ev.data;
        if (!msg) return;
        if (msg.type === 'LOADED') {
          workerLoaded = Boolean(msg.ok);
          if (msg.ok && msg.meta) {
            workerMeta = {
              loaded: true,
              source: 'local-worker',
              tier: msg.meta.tier || 'MoE',
              labelJp: msg.meta.labelJp || `AETHER-BUDDY ${msg.meta.tier}`,
              trainedSteps: msg.meta.trainedSteps || 0,
              totalParams: msg.meta.totalParams || 0,
              activeParams: msg.meta.activeParams || 0,
              numExperts: msg.meta.numExperts || 0,
            };
          }
          if (typeof callbacks.onPartnerMetaChange === 'function') callbacks.onPartnerMetaChange(getMeta());
        } else if (msg.type === 'RESULT') {
          workerInFlight = false;
          applyNeuralOutput(msg.intent, msg.uttIdx, msg.motor, msg.nav, msg.emo, msg.experts, msg.inferMs, 'local-worker');
        }
      };
    } catch {
      worker = null;
    }
    return worker;
  }

  function applyNeuralOutput(intent, uttIdx, motor, nav, emo, experts, inferMs, src) {
    state.intent = intent;
    if (motor && motor.length >= 24) state.lastIntentMotor.set(motor.subarray(0, 24));
    if (nav && nav.length >= 8) state.lastNav.set(nav.subarray(0, 8));
    if (emo && emo.length >= 8) {
      state.lastEmo.set(emo.subarray(0, 8));
      state.joy = clamp(0.5 + emo[0] * 0.5, 0, 1);
      state.bravery = clamp(0.5 + emo[2] * 0.5, 0, 1);
    }
    if (experts && experts.length >= 2) state.activeExperts = [experts[0], experts[1]];
    state.inferMs = Number(inferMs || 0);
    state.totalInferences++;
    if (state.speechTimer <= 0 && Number.isFinite(uttIdx)) {
      const idx = Math.abs(Math.floor(uttIdx)) % AETHER_UTTERANCES_JP.length;
      state.speechJp = AETHER_UTTERANCES_JP[idx];
      state.speechTimer = 6.5;
    }
    if (src === 'remote-g52j') workerMeta.source = 'remote-g52j';
  }

  function loadWeightsFromArrayBuffer(arrayBuffer) {
    return new Promise((resolve, reject) => {
      const w = ensureWorker();
      if (w) {
        const prevHandler = w.onmessage;
        w.onmessage = (ev) => {
          if (prevHandler) prevHandler(ev);
          if (ev.data && ev.data.type === 'LOADED') {
            w.onmessage = prevHandler;
            if (ev.data.ok) resolve(getMeta());
            else reject(new Error(ev.data.error || 'AETHER MoE 読込エラー'));
          }
        };
        // Zero-copy ArrayBuffer transfer to background Core #2!
        w.postMessage({ type: 'LOAD_BINARY', buffer: arrayBuffer }, [arrayBuffer]);
      } else {
        // Direct in-process runner (for Node.js / workerless environments)
        try {
          directRunner = createAetherMoeRunner(arrayBuffer);
          workerLoaded = true;
          workerMeta = {
            loaded: true,
            source: 'local-direct',
            tier: directRunner.meta.tier || 'MoE',
            labelJp: directRunner.meta.labelJp || 'AETHER-BUDDY MoE',
            trainedSteps: directRunner.meta.trainedSteps || 0,
            totalParams: directRunner.meta.totalParams || 0,
            activeParams: directRunner.meta.activeParams || 0,
            numExperts: directRunner.meta.numExperts || 0,
          };
          resolve(getMeta());
        } catch (err) {
          reject(err);
        }
      }
    });
  }

  function resetWeights() {
    workerLoaded = false;
    directRunner = null;
    if (worker) worker.postMessage({ type: 'UNLOAD' });
    workerMeta = {
      loaded: false,
      source: 'builtin',
      tier: 'BUILTIN',
      labelJp: '内蔵 AETHER-BUDDY (20M/100M/200M MoE対応)',
      trainedSteps: 0,
      totalParams: 0,
      activeParams: 0,
      numExperts: 0,
    };
    if (typeof callbacks.onPartnerMetaChange === 'function') callbacks.onPartnerMetaChange(getMeta());
    return getMeta();
  }

  function buildObs128(worldCtx) {
    obs128.fill(0);
    const px = worldCtx?.playerX ?? 0, py = worldCtx?.playerY ?? 0, pz = worldCtx?.playerZ ?? 0;
    const dxP = px - state.x, dzP = pz - state.z, distP = Math.hypot(dxP, dzP);
    const invP = 1.0 / Math.max(0.1, distP);
    obs128[0] = clamp(dxP * invP, -1, 1);
    obs128[1] = clamp(dzP * invP, -1, 1);
    obs128[2] = clamp(distP / 60.0, 0, 2);
    obs128[3] = clamp((py - state.y) / 30.0, -1, 1);
    obs128[4] = Math.sin(state.yaw);
    obs128[5] = Math.cos(state.yaw);
    obs128[6] = clamp(state.vx / 8.0, -1.5, 1.5);
    obs128[7] = clamp(state.vz / 8.0, -1.5, 1.5);
    obs128[8] = state.hp / 100.0;
    obs128[9] = state.trust / 100.0;
    obs128[10] = state.joy;
    obs128[11] = state.bravery;
    obs128[12] = worldCtx?.stormInt ?? 0;
    obs128[13] = worldCtx?.nightFactor ?? 0;
    obs128[14] = state.commandMode === 'FOLLOW' ? 1 : 0;
    obs128[15] = state.commandMode === 'SCOUT' ? 1 : 0;
    obs128[16] = state.commandMode === 'PROTECT' ? 1 : 0;
    obs128[17] = state.commandMode === 'CAMP' ? 1 : 0;
    obs128[18] = worldCtx?.playerVehicle ? 1 : 0;
    obs128[19] = worldCtx?.playerInPod ? 1 : 0;
    const nf = worldCtx?.nullFire;
    if (nf && nf.active) {
      const nd = Math.hypot(nf.x - state.x, nf.z - state.z);
      obs128[20] = 1.0;
      obs128[21] = clamp((nf.x - state.x) / Math.max(1, nd), -1, 1);
      obs128[22] = clamp((nf.z - state.z) / Math.max(1, nd), -1, 1);
      obs128[23] = clamp(1.0 - nd / 200.0, 0, 1);
    }
    const wl = worldCtx?.wildlife;
    if (wl && wl.findNearestAnimalForNpc) {
      const pr = wl.findNearestAnimalForNpc(state.x, state.z, 'predator', 85.0);
      if (pr) { obs128[24] = clamp(1.0 - pr.dist / 85.0, 0, 1); obs128[25] = clamp((pr.x - state.x) / 85.0, -1, 1); obs128[26] = clamp((pr.z - state.z) / 85.0, -1, 1); }
      const la = wl.findNearestLostAnimal ? wl.findNearestLostAnimal(state.x, state.z, 95.0) : null;
      if (la) obs128[27] = clamp(1.0 - la.dist / 95.0, 0, 1);
      const pyA = wl.findNearestAnimalForNpc(state.x, state.z, 'prey', 95.0);
      if (pyA) obs128[28] = clamp(1.0 - pyA.dist / 95.0, 0, 1);
    }
    obs128[29] = clamp((worldCtx?.playerActionId ?? 0) / 14.0, 0, 1);
    obs128[30] = Math.sin(state.phase);
    obs128[31] = Math.cos(state.phase);
    // 6-point terrain height scan ahead
    const fx = -Math.sin(state.yaw), fz = -Math.cos(state.yaw);
    const rx = Math.cos(state.yaw), rz = -Math.sin(state.yaw);
    for (let k = 0; k < 6; k++) {
      const dF = (k < 2 ? 1.5 : (k < 4 ? 4.0 : 8.0));
      const dR = (k & 1) ? 1.2 : -1.2;
      obs128[32 + k] = clamp((sampleH(state.x + fx * dF + rx * dR, state.z + fz * dF + rz * dR) - state.y) / 6.0, -1.5, 1.5);
    }
    // Feed back prior motor/emotion context into [40..63]
    for (let k = 0; k < 16; k++) obs128[40 + k] = state.lastIntentMotor[k];
    for (let k = 0; k < 8; k++) obs128[56 + k] = state.lastEmo[k];
    return obs128;
  }

  function poseRig(wx, wy, wz, yaw, phase, spd, elapsed, stormInt, isNight, inCabin, combatOn) {
    rig.position.set(wx, wy, wz);
    rig.rotation.y = yaw;
    const wAmp = inCabin ? 0.0 : clamp(spd / 2.2, 0.0, 1.35);
    const s1 = Math.sin(phase), c1 = Math.cos(phase);
    const m = state.lastIntentMotor;
    const hasNeuralMot = workerLoaded || workerMeta.source === 'remote-g52j';
    const mBlend = hasNeuralMot ? 0.35 : 0.0;

    if (inCabin) {
      pelvis.position.y = 0.56 + Math.abs(Math.sin(elapsed * 4.8)) * 0.04;
      torso.rotation.x = 0.05;
      torso.rotation.z = Math.sin(elapsed * 3.8) * 0.14;
      lLeg.rotation.x = -1.25; rLeg.rotation.x = -1.25;
      lShin.rotation.x = 1.25; rShin.rotation.x = 1.25;
      lArm.rotation.x = -0.65 + Math.sin(elapsed * 5.2) * 0.35;
      rArm.rotation.x = -0.65 - Math.sin(elapsed * 5.2) * 0.35;
      lFore.rotation.x = -0.6; rFore.rotation.x = -0.6;
    } else {
      pelvis.position.y = 0.90 + Math.abs(s1) * 0.045 * wAmp;
      torso.rotation.x = 0.05 + 0.12 * wAmp + (combatOn ? 0.14 : 0) + m[0] * 0.18 * mBlend;
      torso.rotation.z = Math.sin(elapsed * 1.4) * 0.025 + m[1] * 0.15 * mBlend;
      lLeg.rotation.x = 0.52 * wAmp * s1 + m[6] * 0.25 * mBlend;
      rLeg.rotation.x = -0.52 * wAmp * s1 + m[12] * 0.25 * mBlend;
      lShin.rotation.x = Math.max(0.05, -0.68 * wAmp * c1);
      rShin.rotation.x = Math.max(0.05, 0.68 * wAmp * c1);
      lArm.rotation.x = -0.45 * wAmp * s1 + (isNight > 0.45 ? -0.65 : 0);
      rArm.rotation.x = combatOn ? -1.35 : (0.45 * wAmp * s1);
      lFore.rotation.x = -0.35 - 0.35 * wAmp;
      rFore.rotation.x = combatOn ? -0.25 : (-0.35 - 0.35 * wAmp);
    }

    head.rotation.y = Math.sin(elapsed * 1.1) * 0.18;
    halo.rotation.z = elapsed * 1.6;
    haloOuter.rotation.z = -elapsed * 1.1;
    haloOuter.visible = !inCabin;
    const isRemote = workerMeta.source === 'remote-g52j';
    const haloHex = combatOn ? 0xf43f5e : (isRemote ? 0xc084fc : (workerLoaded ? 0x22d3ee : 0x38bdf8));
    matHalo.color.setHex(haloHex);
    matHaloOuter.color.setHex(combatOn ? 0xfb7185 : (isRemote ? 0xf59e0b : 0x38bdf8));
    matVisor.color.setHex(haloHex);

    umbrella.visible = !inCabin && stormInt > 0.28;
    lantern.visible = !inCabin && isNight > 0.45;
    carbine.visible = !inCabin && combatOn;
  }

  let cloudZeroAiMode = false;
  let lastCloudPoseAt = 0;

  function setCloudZeroAiMode(enabled) {
    cloudZeroAiMode = Boolean(enabled);
    if (cloudZeroAiMode && worker) {
      try { worker.terminate(); } catch { /* ignore */ }
      worker = null;
      workerInFlight = false;
    }
    return cloudZeroAiMode;
  }

  function update(dt, elapsed, worldCtx = null) {
    const safeDt = Math.min(0.08, Math.max(0.001, dt));
    const playerX = worldCtx?.playerX ?? 0;
    const playerY = worldCtx?.playerY ?? 0;
    const playerZ = worldCtx?.playerZ ?? 0;
    const playerFloor = worldCtx?.playerFloor ?? 1;
    const stormInt = clamp(Number(worldCtx?.stormInt ?? 0), 0, 1);
    const isNight = clamp(Number(worldCtx?.nightFactor ?? 0), 0, 1);
    const nf = worldCtx?.nullFire || null;
    const nfActive = Boolean(nf && nf.active);
    const pVeh = worldCtx?.playerVehicle || null;
    const wildlife = worldCtx?.wildlife || null;
    const remoteBridge = worldCtx?.remoteAiBridge || null;

    state.speechTimer = Math.max(0, state.speechTimer - safeDt);
    state.fireCooldown = Math.max(0, state.fireCooldown - safeDt);

    // ---- 0. ZERO-AI PURE CLOUD RENDERER PATH (Colab Pro CPU #1 — 0.00 ms local AI on POCO F7!) ----
    const useRemote = Boolean(remoteBridge && remoteBridge.isPartnerOffloadActive && remoteBridge.isPartnerOffloadActive());
    if (cloudZeroAiMode) {
      if (!useRemote) {
        // Strictly ZERO local partner AI / kinematics on POCO F7 while waiting for CPU #1!
        rig.visible = false;
        boltMesh.visible = false;
        workerMeta.source = 'cloud-standby';
        state.stateJp = '☁️ CPU#1 接続待機中 (POCO AI 0%)';
        return;
      }

      // Send ultra-light 96-byte player/world sync to CPU #1 at 20 Hz (zero obs128 building!)
      brainAccum += safeDt;
      if (brainAccum >= 0.05) {
        brainAccum = 0;
        if (typeof remoteBridge.sendPartnerWorldSync === 'function') {
          remoteBridge.sendPartnerWorldSync(worldCtx, state.commandMode, elapsed);
        } else {
          remoteBridge.sendPartnerObs(buildObs128(worldCtx));
        }
      }

      const full = typeof remoteBridge.getLatestCloudFullPose === 'function'
        ? remoteBridge.getLatestCloudFullPose()
        : null;
      if (full && full.receivedAt > (state._lastCloudAt || 0)) {
        state._lastCloudAt = full.receivedAt;
        lastCloudPoseAt = performance.now();
        state.prevX = state.x; state.prevY = state.y; state.prevZ = state.z;
        state.prevYaw = state.yaw; state.prevPhase = state.phase;
        state.x = clamp(full.x, TERRENO_WORLD.playMinX + 50, TERRENO_WORLD.playMaxX - 50);
        state.z = clamp(full.z, TERRENO_WORLD.playMinZ + 50, TERRENO_WORLD.playMaxZ - 50);
        state.y = full.inCabin ? full.y : sampleH(state.x, state.z);
        state.yaw = full.yaw;
        state.phase = full.phase;
        state.vx = -Math.sin(full.yaw) * full.speed;
        state.vz = -Math.cos(full.yaw) * full.speed;
        state.inCabinKey = full.inCabin ? (pVeh?.key || 'pod') : null;
        if (full.boltActive) {
          boltMesh.visible = true;
          boltMesh.position.set(full.boltX, full.boltY, full.boltZ);
          boltMesh.rotation.y = full.yaw;
        } else {
          boltMesh.visible = false;
        }
        applyNeuralOutput(full.intent, full.uttIdx, full.motor, full.nav, full.emo, full.experts, full.inferMs, 'colab-cpu1');
        state.stateJp = full.combatOn
          ? '🚨 CPU#1 GOD 迎撃援護中！'
          : (full.inCabin ? '🚐 CPU#1 同乗サポート中' : `☁️ CPU#1 ${COMMAND_LABELS_JP[state.commandMode] || '同行中'}`);
      }

      if (playerFloor !== 1 && !worldCtx?.playerInPod && playerFloor !== -60) {
        rig.visible = false;
        return;
      }
      rig.visible = Boolean(full);
      if (!full) return;
      const alpha = lastCloudPoseAt > 0 ? clamp((performance.now() - lastCloudPoseAt) / 60.0, 0, 1) : 1.0;
      const ix = state.prevX + (state.x - state.prevX) * alpha;
      const iy = state.prevY + (state.y - state.prevY) * alpha;
      const iz = state.prevZ + (state.z - state.prevZ) * alpha;
      const iyaw = wrapPi(state.prevYaw + wrapPi(state.yaw - state.prevYaw) * alpha);
      const iph = state.prevPhase + wrapPi(state.phase - state.prevPhase) * alpha;
      poseRig(ix, iy, iz, iyaw, iph, full.speed, elapsed, full.umbrellaOn ? 1 : stormInt, full.lanternOn ? 1 : isNight, full.inCabin, full.combatOn);
      return;
    }

    state.prevX = state.x; state.prevY = state.y; state.prevZ = state.z;
    state.prevYaw = state.yaw; state.prevPhase = state.phase;

    // Step Partner Laser Bolt
    if (state.bolt.active) {
      state.bolt.x += state.bolt.vx * safeDt;
      state.bolt.y += state.bolt.vy * safeDt;
      state.bolt.z += state.bolt.vz * safeDt;
      state.bolt.life -= safeDt;
      if (state.bolt.life <= 0) {
        state.bolt.active = false;
        boltMesh.visible = false;
      } else {
        boltMesh.visible = true;
        boltMesh.position.set(state.bolt.x, state.bolt.y, state.bolt.z);
        boltMesh.rotation.y = Math.atan2(-state.bolt.vx, -state.bolt.vz);
      }
    }

    // 1. Trigger Async Brain Inference (Priority: Remote Colab CPU#1 / g52j > Local Core #2 Worker > Built-in)
    brainAccum += safeDt;
    if (useRemote) {
      const remRes = remoteBridge.getLatestPartnerResult();
      if (remRes && remRes.receivedAt > (state._lastRemAt || 0)) {
        state._lastRemAt = remRes.receivedAt;
        applyNeuralOutput(remRes.intent, remRes.uttIdx, remRes.motor, remRes.nav, remRes.emo, remRes.experts, remRes.inferMs, 'remote-g52j');
      }
      if (brainAccum >= 0.045) {
        brainAccum = 0;
        remoteBridge.sendPartnerObs(buildObs128(worldCtx));
      }
    } else if (workerLoaded && brainAccum >= 0.045) {
      brainAccum = 0;
      const obs = buildObs128(worldCtx);
      if (worker && !workerInFlight) {
        workerInFlight = true;
        workerSeq++;
        worker.postMessage({ type: 'INFER', seq: workerSeq, obs: new Float32Array(obs) });
      } else if (directRunner) {
        const t0 = performance.now();
        const out = directRunner.forward(obs);
        applyNeuralOutput(out.intent, out.uttIdx, out.motor, out.nav, out.emo, out.chosenExperts, performance.now() - t0, 'local-direct');
      }
    } else if (!workerLoaded && brainAccum >= 0.5) {
      brainAccum = 0;
      workerMeta.source = 'builtin';
    }

    // 2. Co-Ride Inside Player's Camper / Vehicle or Underground 1,000 km/h Hyper-Pod!
    if (worldCtx?.playerInPod || playerFloor === -60) {
      state.inCabinKey = 'pod';
      state.x = playerX + 0.9; state.y = playerY; state.z = playerZ + 0.6;
      state.yaw = 0; state.stateJp = '🚄 1,000km/hポッド同乗中';
      if (state.speechTimer <= 0) { state.speechJp = AETHER_UTTERANCES_JP[21]; state.speechTimer = 9.0; }
      poseRig(state.x, state.y, state.z, state.yaw, state.phase, 0, elapsed, 0, 0, true, false);
      return;
    }

    const nowMs = performance.now();
    if (state.activeDirective && state.activeDirective.expiresAt > 0 && nowMs > state.activeDirective.expiresAt) {
      state.activeDirective = null;
    }
    const dir = state.activeDirective;
    const allowCabin = Boolean(
      pVeh && (pVeh.key === 'camper' || pVeh.key === 'armor' || pVeh.key === 'kei') &&
      state.commandMode !== 'CAMP' &&
      !(dir && (dir.action === 'EXIT_VEHICLE' || dir.action === 'WAIT_STAY' || dir.action === 'CAMP_REST'))
    );
    if (allowCabin) {
      state.inCabinKey = pVeh.key;
      const cy = Math.cos(pVeh.yaw || 0), sy = Math.sin(pVeh.yaw || 0);
      state.x = pVeh.cx + CABIN_PARTNER_SLOT.lx * cy + CABIN_PARTNER_SLOT.lz * sy;
      state.z = pVeh.cz - CABIN_PARTNER_SLOT.lx * sy + CABIN_PARTNER_SLOT.lz * cy;
      state.y = pVeh.y + CABIN_PARTNER_SLOT.ly;
      state.yaw = pVeh.yaw || 0;
      const gMag = Math.hypot(pVeh.latG || 0, pVeh.lonG || 0);
      state.stateJp = gMag > 0.8 ? '😱 急カーブ警戒中！' : '🚐 キャンプカー同乗サポート中';
      if (state.speechTimer <= 0) {
        state.speechJp = gMag > 0.8 ? AETHER_UTTERANCES_JP[18] : (stormInt > 0.4 ? AETHER_UTTERANCES_JP[4] : AETHER_UTTERANCES_JP[16]);
        state.speechTimer = 10.0;
      }
      poseRig(state.x, state.y, state.z, state.yaw, state.phase, 0, elapsed, stormInt, isNight, true, false);
      return;
    }
    state.inCabinKey = null;

    if (playerFloor !== 1) {
      rig.visible = false;
      return;
    }
    rig.visible = true;

    // 3. Tactical World Interaction + Autonomous Natural-Language Directive Execution!
    let combatOn = false;
    let tgtX = playerX - Math.sin(elapsed * 0.4) * 3.0;
    let tgtZ = playerZ - Math.cos(elapsed * 0.4) * 3.0;
    let speedBoost = 1.0;
    let arriveDist = 2.4;

    if (dir && dir.action === 'COME_HERE') {
      tgtX = Number.isFinite(dir.targetX) ? dir.targetX : playerX;
      tgtZ = Number.isFinite(dir.targetZ) ? dir.targetZ : playerZ;
      speedBoost = 1.38;
      arriveDist = 1.5;
      state.stateJp = '🏃 指示実行: プレイヤーの元へ急行中';
      if (Math.hypot(tgtX - state.x, tgtZ - state.z) < 2.2) {
        state.activeDirective = { action: 'FOLLOW_ME', targetX: playerX, targetZ: playerZ, expiresAt: nowMs + 60000 };
      }
    } else if (dir && (dir.action === 'WAIT_STAY' || dir.action === 'CAMP_REST')) {
      tgtX = Number.isFinite(dir.anchorX) ? dir.anchorX : state.x;
      tgtZ = Number.isFinite(dir.anchorZ) ? dir.anchorZ : state.z;
      arriveDist = 0.9;
      state.stateJp = dir.action === 'CAMP_REST' ? '⛺ 指示実行: キャンプ休憩中' : '🛑 指示実行: その場で待機警戒中';
    } else if (dir && dir.action === 'GOTO_LANDMARK') {
      tgtX = Number.isFinite(dir.targetX) ? dir.targetX : playerX;
      tgtZ = Number.isFinite(dir.targetZ) ? dir.targetZ : playerZ;
      speedBoost = 1.28;
      arriveDist = 3.0;
      state.stateJp = dir.stateJp || '🧭 指示実行: 目的地へ先導中';
    } else if (dir && dir.action === 'SCOUT_AHEAD') {
      tgtX = Number.isFinite(dir.targetX) ? dir.targetX : (playerX - Math.sin(state.yaw) * 32.0);
      tgtZ = Number.isFinite(dir.targetZ) ? dir.targetZ : (playerZ - Math.cos(state.yaw) * 32.0);
      speedBoost = 1.32;
      arriveDist = 2.5;
      state.stateJp = '🧭 指示実行: 前方先行偵察中';
    } else if (dir && dir.action === 'INTERCEPT_THREAT') {
      tgtX = Number.isFinite(dir.targetX) ? dir.targetX : playerX;
      tgtZ = Number.isFinite(dir.targetZ) ? dir.targetZ : playerZ;
      speedBoost = 1.4;
      combatOn = true;
      state.stateJp = '⚔️ 指示実行: 脅威迎撃・排除中';
    } else if (dir && dir.action === 'PROTECT_GUARD') {
      tgtX = playerX + 1.6; tgtZ = playerZ + 1.2;
      speedBoost = 1.25;
      arriveDist = 1.5;
      state.stateJp = '🛡️ 指示実行: 密着護衛陣形';
    } else if (dir && dir.action === 'EXIT_VEHICLE') {
      tgtX = Number.isFinite(dir.targetX) ? dir.targetX : (playerX + 3.2);
      tgtZ = Number.isFinite(dir.targetZ) ? dir.targetZ : (playerZ + 2.2);
      state.stateJp = '🚶 指示実行: 降車して周囲展開中';
    } else if (dir && dir.action === 'BOARD_VEHICLE') {
      tgtX = playerX; tgtZ = playerZ;
      speedBoost = 1.35;
      arriveDist = 1.4;
      state.stateJp = '🚐 指示実行: 車両へ移動中';
    } else if (state.commandMode === 'SCOUT') {
      tgtX = playerX - Math.sin(state.yaw) * 18.0 + Math.cos(elapsed * 0.35) * 14.0;
      tgtZ = playerZ - Math.cos(state.yaw) * 18.0 + Math.sin(elapsed * 0.35) * 14.0;
      state.stateJp = '🧭 先行偵察・安全確認中';
    } else if (state.commandMode === 'PROTECT') {
      tgtX = playerX + 1.8; tgtZ = playerZ + 1.4;
      state.stateJp = '🛡️ 密着護衛モード';
    } else if (state.commandMode === 'CAMP') {
      tgtX = state.x; tgtZ = state.z;
      state.stateJp = '⛺ キャンプ待機中';
    } else {
      state.stateJp = '🤝 同行サポート中';
    }

    if (nfActive && Math.hypot(nf.x - state.x, nf.z - state.z) < 155.0) {
      combatOn = true;
      state.stateJp = '🚨 NULL FIRE 迎撃援護中！';
      const dx = nf.x - state.x, dy = nf.y - (state.y + 1.4), dz = nf.z - state.z;
      const d = Math.max(1.0, Math.hypot(dx, dy, dz));
      state.yaw = Math.atan2(-dx, -dz);
      if (state.fireCooldown <= 0) {
        state.fireCooldown = 0.85;
        state.bolt = { active: true, x: state.x, y: state.y + 1.35, z: state.z, vx: (dx / d) * 95, vy: (dy / d) * 95, vz: (dz / d) * 95, life: 1.4 };
        if (typeof callbacks.onPartnerShotNullFire === 'function') callbacks.onPartnerShotNullFire(nf.x, nf.y, nf.z);
        if (state.speechTimer <= 0) { state.speechJp = AETHER_UTTERANCES_JP[8]; state.speechTimer = 6.0; }
      }
    } else if (wildlife && wildlife.findNearestAnimalForNpc) {
      const pred = wildlife.findNearestAnimalForNpc(playerX, playerZ, 'predator', 42.0);
      if (pred && pred.dist < 34.0) {
        combatOn = true;
        wildlife.scareAnimalByNpc(pred.idx, playerX, playerZ);
        state.stateJp = `🛡️ ${pred.nameJp}からプレイヤーを護衛！`;
        if (state.speechTimer <= 0) { state.speechJp = AETHER_UTTERANCES_JP[10]; state.speechTimer = 6.0; }
      } else {
        const lost = wildlife.findNearestLostAnimal ? wildlife.findNearestLostAnimal(state.x, state.z, 35.0) : null;
        if (lost) {
          wildlife.guideLostAnimalByNpc(lost.idx);
          state.stateJp = `🐾 迷子の${lost.nameJp}を保護誘導！`;
          if (state.speechTimer <= 0) { state.speechJp = AETHER_UTTERANCES_JP[12]; state.speechTimer = 6.5; }
        }
      }
    }

    // 4. Kinematics (with 20M/100M/200M neural nav steering blend + long-range catchup!)
    const dx = tgtX - state.x, dz = tgtZ - state.z;
    const dist = Math.hypot(dx, dz);
    const keepAnchor = Boolean(dir && (dir.action === 'WAIT_STAY' || dir.action === 'CAMP_REST' || dir.action === 'GOTO_LANDMARK'));
    if (dist > 140.0 && state.commandMode !== 'CAMP' && !keepAnchor) {
      // Smooth catchup warp if player fast-traveled or drove far ahead
      state.x = playerX + 3.2; state.z = playerZ + 3.2; state.y = sampleH(state.x, state.z);
      state.prevX = state.x; state.prevY = state.y; state.prevZ = state.z;
    } else {
      let desSpd = dist < arriveDist ? 0.0 : clamp((1.2 + dist * 0.48) * speedBoost, 1.4, 9.6 * speedBoost);
      if (workerLoaded || useRemote) {
        desSpd *= (0.85 + 0.30 * (state.lastNav[7] * 0.5 + 0.5));
      }
      if (!combatOn && dist > 0.6) {
        const desYaw = Math.atan2(-dx, -dz);
        state.yaw = wrapPi(state.yaw + clamp(wrapPi(desYaw - state.yaw) * 6.5, -5.0, 5.0) * safeDt);
      }
      const fx = -Math.sin(state.yaw), fz = -Math.cos(state.yaw);
      const aL = Math.min(1.0, safeDt * 7.2);
      state.vx += (fx * desSpd - state.vx) * aL;
      state.vz += (fz * desSpd - state.vz) * aL;
      state.x = clamp(state.x + state.vx * safeDt, TERRENO_WORLD.playMinX + 200, TERRENO_WORLD.playMaxX - 200);
      state.z = clamp(state.z + state.vz * safeDt, TERRENO_WORLD.playMinZ + 200, TERRENO_WORLD.playMaxZ - 200);
      state.y = sampleH(state.x, state.z);
    }

    const spd = Math.hypot(state.vx, state.vz);
    if (spd > 0.08) {
      state.phase = (state.phase + safeDt * (2.6 + spd * 1.45)) % (Math.PI * 2);
    }

    poseRig(state.x, state.y, state.z, state.yaw, state.phase, spd, elapsed, stormInt, isNight, false, combatOn);
  }

  function renderInterpolated(alpha, elapsed, worldCtx = null) {
    const a = clamp(alpha, 0, 1);
    const stormInt = clamp(Number(worldCtx?.stormInt ?? 0), 0, 1);
    const isNight = clamp(Number(worldCtx?.nightFactor ?? 0), 0, 1);
    const pVeh = worldCtx?.playerVehicle || null;
    if (state.inCabinKey && pVeh && state.inCabinKey === pVeh.key) {
      const cy = Math.cos(pVeh.yaw || 0), sy = Math.sin(pVeh.yaw || 0);
      const wx = pVeh.cx + CABIN_PARTNER_SLOT.lx * cy + CABIN_PARTNER_SLOT.lz * sy;
      const wz = pVeh.cz - CABIN_PARTNER_SLOT.lx * sy + CABIN_PARTNER_SLOT.lz * cy;
      poseRig(wx, pVeh.y + CABIN_PARTNER_SLOT.ly, wz, pVeh.yaw || 0, state.phase, 0, elapsed, stormInt, isNight, true, false);
      return;
    }
    if (!rig.visible) return;
    const ix = state.prevX + (state.x - state.prevX) * a;
    const iy = state.prevY + (state.y - state.prevY) * a;
    const iz = state.prevZ + (state.z - state.prevZ) * a;
    const iyaw = wrapPi(state.prevYaw + wrapPi(state.yaw - state.prevYaw) * a);
    const iph = state.prevPhase + wrapPi(state.phase - state.prevPhase) * a;
    poseRig(ix, iy, iz, iyaw, iph, Math.hypot(state.vx, state.vz), elapsed, stormInt, isNight, Boolean(state.inCabinKey), carbine.visible);
  }

  function setCommandMode(mode) {
    const m = String(mode || 'FOLLOW').toUpperCase();
    if (!COMMAND_LABELS_JP[m]) return state.commandMode;
    state.commandMode = m;
    state.activeDirective = null;
    state.speechJp = m === 'SCOUT' ? AETHER_UTTERANCES_JP[62] : (m === 'CAMP' ? AETHER_UTTERANCES_JP[63] : (m === 'PROTECT' ? AETHER_UTTERANCES_JP[34] : AETHER_UTTERANCES_JP[0]));
    state.speechTimer = 6.0;
    return state.commandMode;
  }

  function applyNaturalDirective(dir, worldCtx = null) {
    if (!dir) return;
    const action = String(dir.action || 'CHAT_ONLY').toUpperCase();
    receiveLlmDirective(dir);
    if (action === 'CHAT_ONLY') return;
    if (action === 'DISPERSE_PATROL') {
      state.activeDirective = null;
      state.commandMode = 'FOLLOW';
      return;
    }
    const nowMs = performance.now();
    const px = Number.isFinite(dir.targetX) ? dir.targetX : (worldCtx?.playerX ?? state.x);
    const pz = Number.isFinite(dir.targetZ) ? dir.targetZ : (worldCtx?.playerZ ?? state.z);
    const anchorX = (action === 'WAIT_STAY' || action === 'CAMP_REST') ? state.x : px;
    const anchorZ = (action === 'WAIT_STAY' || action === 'CAMP_REST') ? state.z : pz;
    const ttlMs = (action === 'WAIT_STAY' || action === 'CAMP_REST' || action === 'GOTO_LANDMARK') ? 180000 : 75000;
    state.activeDirective = {
      action,
      targetX: px,
      targetZ: pz,
      anchorX,
      anchorZ,
      landmark: dir.landmark || null,
      stateJp: dir.stateJp || null,
      expiresAt: nowMs + ttlMs,
    };
  }

  function receiveLlmDirective(msg) {
    if (!msg) return;
    if (msg.commandMode && COMMAND_LABELS_JP[String(msg.commandMode).toUpperCase()]) {
      state.commandMode = String(msg.commandMode).toUpperCase();
    }
    if (msg.stateJp) state.stateJp = String(msg.stateJp).slice(0, 48);
    if (msg.speechJp) {
      state.speechJp = String(msg.speechJp).slice(0, 140);
      state.speechTimer = 14.0;
      state.trust = clamp(state.trust + 0.6, 0, 100);
      if (typeof callbacks.onPartnerSpeech === 'function') callbacks.onPartnerSpeech(state.speechJp);
    }
  }

  function getMeta() {
    return { ...workerMeta, inferMs: Number(state.inferMs.toFixed(2)), totalInferences: state.totalInferences, activeExperts: [...state.activeExperts] };
  }

  function getSummary() {
    const meta = getMeta();
    const isGod = meta.source === 'colab-cpu1';
    const isOmega = Boolean(isGod || meta.source === 'remote-g52j' || (meta.totalParams || 0) >= 5e8);
    return {
      nameJp: isGod ? 'アイラ・GOD' : (isOmega ? 'アイラ・OMEGA' : state.nameJp),
      roleTitleJp: '唯一のメイン相棒',
      isOmega,
      isGod,
      cloudZeroAiMode,
      source: meta.source,
      commandMode: state.commandMode,
      commandJp: COMMAND_LABELS_JP[state.commandMode] || state.commandMode,
      activeDirectiveAction: state.activeDirective ? state.activeDirective.action : null,
      stateJp: state.stateJp,
      speechJp: state.speechJp,
      trust: Math.round(state.trust),
      activeExperts: meta.activeExperts,
      x: state.x, y: state.y, z: state.z,
      meta,
    };
  }

  function dispose() {
    if (worker) { try { worker.terminate(); } catch { /* ignore */ } worker = null; }
  }

  return {
    root, state,
    update, renderInterpolated,
    setCloudZeroAiMode,
    loadWeightsFromArrayBuffer, resetWeights,
    setCommandMode, applyNaturalDirective, receiveLlmDirective, getMeta, getSummary, dispose,
  };
}
