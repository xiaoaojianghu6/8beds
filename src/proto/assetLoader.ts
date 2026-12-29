/**
 * GLB 资产异步热加载器（配合 public/assets/models/manifest.json）。
 *
 * 特性：
 * - 仅请求 manifest 中 enabled: true 的模型，零 404 控制台报错
 * - 自动启用 castShadow / receiveShadow 并轻微校准 PBR 金属度/粗糙度，融入深夜病房光影
 * - 提供 normalizeModel()，支持免费 Tripo 3D 导出的任意比例角色 GLB 一键对齐尺寸与底部原点
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export type ModelSlot =
  | "bed_frame"
  | "nurse_station"
  | "window_frame"
  | "double_door"
  | "waiting_bench"
  | "wall_clock"
  | "iv_stand"
  | "doctor"
  | "patient_generic"
  | "patient_fever"
  | "patient_trauma"
  | "patient_critical";

interface ManifestEntry {
  enabled: boolean;
  url: string;
}

interface Manifest {
  version: number;
  assets: Partial<Record<ModelSlot, ManifestEntry>>;
}

export type LoadedModels = Partial<Record<ModelSlot, THREE.Group>>;

export function normalizeModel(
  root: THREE.Object3D,
  targetSize: { x?: number; y?: number; z?: number },
): THREE.Group {
  const wrapper = new THREE.Group();
  const clone = root.clone(true);

  clone.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const m = child as THREE.Mesh;
      m.castShadow = true;
      m.receiveShadow = true;
      if (m.material && (m.material as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        const mat = (m.material as THREE.MeshStandardMaterial).clone();
        // 避免 Sculta 纯色高金属面在暗夜环境下发黑
        if (mat.metalness > 0.5 && mat.roughness < 0.35) {
          mat.roughness = 0.36;
          mat.metalness = 0.48;
        }
        // 收敛灯罩等自发光强度，避免 Bloom 过曝成刺眼白球，保留灯罩本身材质纹理
        const lum = mat.emissive.r + mat.emissive.g + mat.emissive.b;
        if (lum > 0.08 && mat.emissiveIntensity > 0.62) {
          mat.emissiveIntensity = 0.58;
        }
        // 输液袋赋予轻微半透明水感
        if (mat.name === "saline_bag") {
          mat.transparent = true;
          mat.opacity = 0.86;
          mat.roughness = 0.16;
        }
        m.material = mat;
      }
    }
  });

  wrapper.add(clone);
  const box = new THREE.Box3().setFromObject(clone);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  // 等比缩放到指定目标维度（优先使用 y，否则取 x 或 z）
  let scale = 1;
  if (targetSize.y && size.y > 1e-4) scale = targetSize.y / size.y;
  else if (targetSize.x && size.x > 1e-4) scale = targetSize.x / size.x;
  else if (targetSize.z && size.z > 1e-4) scale = targetSize.z / size.z;

  clone.scale.multiplyScalar(scale);
  clone.position.set(
    -center.x * scale,
    -box.min.y * scale,
    -center.z * scale,
  );
  return wrapper;
}

export async function loadWardModels(): Promise<LoadedModels> {
  const out: LoadedModels = {};
  let manifest: Manifest;
  try {
    const res = await fetch("/assets/models/manifest.json", { cache: "no-cache" });
    if (!res.ok) return out;
    manifest = (await res.json()) as Manifest;
  } catch {
    return out;
  }

  const loader = new GLTFLoader();
  const entries = Object.entries(manifest.assets) as Array<[ModelSlot, ManifestEntry | undefined]>;
  await Promise.all(
    entries.map(async ([slot, entry]) => {
      if (!entry?.enabled || !entry.url) return;
      try {
        const gltf = await loader.loadAsync(entry.url);
        out[slot] = gltf.scene;
      } catch {
        // 单个模型缺失时保持程序化兜底，不破坏渲染
      }
    }),
  );
  return out;
}
