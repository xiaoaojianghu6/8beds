# 3D 模型资产目录

本目录存放 Three.js 实时加载的 `.glb` 资产，并通过 `manifest.json` 声明启用状态（避免无效 404 请求）。

## 现有硬表面资产（由 Sculta 生成）

源脚本位于 `tools/models/*.sculta`：

- `bed_frame.glb`：现代医疗病床框架（脚轮、液压底架、倒角托盘、带镂空握把的床头/床尾板、防坠圆管护栏）
- `nurse_station.glb`：夜班护士站（踢脚线、倒角柜台、三层抽屉、银行家台灯、显示器外壳、病历夹）
- `window_frame.glb`：深凹落地窗框（倒角外框、凸出窗台、中挺横梁、顶部卷帘罩盒）

重新导出命令（零 GPU，毫秒级）：

```bash
npx -y sculta-3d eval --scene --no-strict --pivot base --smooth 35 \
  --out public/assets/models/bed_frame.glb tools/models/bed_frame.sculta
```

## 免费人物热插槽（可选）

若使用 Tripo 3D 网页免费额度或其他开源工具导出了带贴图人物模型，只需：

1. 将 `.glb` 文件放入本目录（例如 `doctor.glb`）。
2. 在 `manifest.json` 里把对应条目的 `"enabled"` 改为 `true`。
3. 刷新页面，加载器会自动做米制尺寸归一化、底部居中对齐与阴影投射，无需改动业务代码。

## 导出规范

- 坐标系：glTF 标准 Y-up，正面朝 `+Z`
- 原点：底部居中 `(0, 0, 0)`
- 面数预算：单件硬表面模型建议 `<= 5000` 三角面
