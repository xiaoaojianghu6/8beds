/**
 * 资源预加载 —— 杜绝「玩家先操作、图片后加载」。
 *
 * 玩家抱怨的场景：点了动作，医生小人还没下载完，演出里人不见了；
 * 进病房底图/床位图一块一块往外蹦。根因是所有 <img> 都是用到才发请求。
 *
 * 策略（两级）：
 *   critical —— 进病房立刻要见的东西（病房底图、床、四型患者、医生两帧、
 *     手图标、走廊配图、当夜开场插画）。main.ts 模块加载时就开拉；
 *     深链接直达某夜时，黑幕标题会等这组解码完再退场（6 秒兜底，弱网不卡死）。
 *   rest —— 其余六夜的开场插画、胜负结算图、菜单底图，后台慢慢拉，不挡人。
 *
 * 下载完还不够：解码也要提前做（img.decode()），否则首次上屏那一刻
 * 浏览器在主线程解码大图，还是会顿一下。
 */

/** 与 ward-view 的 ART/NIGHT_ART 同源的一份清单（图片路径是稳定约定，不散装）。 */
const CRITICAL: string[] = [
  "assets/art/backgrounds/bg_ward_embedded.jpg",
  "assets/art/sprites/bed_clean.jpg",
  "assets/art/sprites/patient_generic.jpg",
  "assets/art/sprites/patient_trauma.jpg",
  "assets/art/sprites/patient_critical.jpg",
  "assets/art/sprites/patient_fever.jpg",
  "assets/art/sprites/doctor_walk.png",
  "assets/art/sprites/doctor_work.png",
  "assets/art/sprites/hand_clean.png",
  "assets/art/sprites/hand_dirty.png",
  "assets/art/sprites/corridor_queue.jpg",
  "assets/art/textures/stain_light.jpg",
  "assets/art/textures/stain_heavy.jpg",
];

const REST: string[] = [
  "assets/art/illustrations/title_ward_moon.jpg",
  "assets/art/illustrations/night_00_calm_begin.jpg",
  "assets/art/illustrations/night_01_first_tests.jpg",
  "assets/art/illustrations/night_02_invisible_spread.jpg",
  "assets/art/illustrations/night_03_the_source.jpg",
  "assets/art/illustrations/night_04_hands_queue.jpg",
  "assets/art/illustrations/night_05_crowded.jpg",
  "assets/art/illustrations/night_06_long_night.jpg",
  "assets/art/illustrations/ending_win_dawn.jpg",
  "assets/art/illustrations/ending_loss_curtain.jpg",
];

const TOTAL = CRITICAL.length + REST.length;
let done = 0;
type ProgressFn = (done: number, total: number) => void;
const progressListeners = new Set<ProgressFn>();

let criticalPromise: Promise<unknown> | null = null;

/** 下载 + 解码一张图；失败静默（图挂了游戏照样能玩，只是丑）。 */
function load(url: string): Promise<void> {
  const img = new Image();
  img.src = `/${url}`;
  const decoded =
    typeof img.decode === "function" ? img.decode() : Promise.resolve();
  return decoded
    .catch(() => {
      /* 单张失败不拖全局 */
    })
    .then(() => {
      done += 1;
      for (const cb of progressListeners) cb(done, TOTAL);
    });
}

/** 启动全部预加载（main.ts 模块初始化时调用一次，重复调用安全）。 */
export function startPreload(): void {
  if (criticalPromise) return;
  criticalPromise = Promise.all(CRITICAL.map(load));
  // 后台组不 await —— 拉完只是暖缓存
  for (const url of REST) void load(url);
}

/**
 * critical 组（+ 深链接当夜的开场插画）就绪。
 * 一次性传入的 extra 也会并行开拉 ——  WardView 用它把「当夜插画」抬进关键组。
 */
export function criticalReady(extra: string[] = []): Promise<unknown> {
  startPreload();
  return Promise.all([criticalPromise, ...extra.map(load)]);
}

/** 订阅加载进度（菜单底部的「正在准备病房 xx%」）。返回退订函数。 */
export function onProgress(cb: ProgressFn): () => void {
  progressListeners.add(cb);
  return () => progressListeners.delete(cb);
}

export function isFullyLoaded(): boolean {
  return done >= TOTAL;
}
