#!/usr/bin/env python3
"""
裁剪龙藏体（SIL OFL 1.1）为两份轻量 WOFF2 子集：
1. public/assets/fonts/doctor-hand-subset.woff2（<= 250KB，用于首屏与病历夹）
2. public/assets/fonts/archive-hand-subset.woff2（按需懒加载，覆盖全部历史病案 tips.ts 与 review.ts）

用法：
  /Users/mac/miniconda3/envs/deep_learning_env/bin/python tools/subset-font.py <LongCang-Regular.ttf>
"""
from __future__ import annotations

import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DOCTOR = ROOT / "public" / "assets" / "fonts" / "doctor-hand-subset.woff2"
OUT_ARCHIVE = ROOT / "public" / "assets" / "fonts" / "archive-hand-subset.woff2"
OUT_DOCTOR.parent.mkdir(parents=True, exist_ok=True)


def strip_js_comments(src: str) -> str:
    src = re.sub(r"/\*[\s\S]*?\*/", "", src)
    src = re.sub(r"//.*", "", src)
    return src


def base_chars() -> set[str]:
    chars: set[str] = set()
    for cp in range(0x20, 0x7F):
        chars.add(chr(cp))
    chars.update("，。！？、；：（）「」『』“”‘’—…·℃%↑↓±×÷→←°₂⁰¹²³⁴⁵⁶⁷⁸⁹")
    chars.update(
        "夜班交接病历单床位空床值班线索便签检测结果已查明生命指标患者原话黄灯红灯绿灯可出院已隔离已检测"
        "神志不清抢救期限残疾会传染病菌安排床位治疗隔离洗手跳过重开音效开关标准俯视低角复位左转右转"
        "回合撑不住黎明清晨出院死亡全部走廊排队还能等超员一起加重方向治反"
    )
    return chars


def collect_files(rel_paths: list[str], include_levels: bool = True) -> str:
    chars = base_chars()
    if include_levels:
        levels_dir = ROOT / "levels"
        if levels_dir.exists():
            for p in levels_dir.rglob("*.json"):
                text = p.read_text(encoding="utf-8", errors="ignore")
                for ch in text:
                    if ord(ch) >= 0x80:
                        chars.add(ch)
    for rel in rel_paths:
        p = ROOT / rel
        if not p.exists():
            continue
        text = strip_js_comments(p.read_text(encoding="utf-8", errors="ignore"))
        for ch in text:
            if ord(ch) >= 0x80:
                chars.add(ch)
    return "".join(sorted(chars))


def run_subset(src: Path, out: Path, text: str, limit_kb: float | None = None) -> None:
    txt_file = out.with_suffix(".chars.txt")
    txt_file.write_text(text, encoding="utf-8")
    cmd = [
        sys.executable,
        "-m",
        "fontTools.subset",
        str(src),
        f"--text-file={txt_file}",
        f"--output-file={out}",
        "--flavor=woff2",
        "--layout-features=kern,liga,calt",
        "--no-hinting",
        "--desubroutinize",
    ]
    subprocess.run(cmd, check=True)
    txt_file.unlink(missing_ok=True)
    size_kb = os.path.getsize(out) / 1024.0
    print(f"Wrote {out.name} ({len(text)} chars, {size_kb:.1f} KB)")
    if limit_kb is not None and size_kb > limit_kb:
        raise SystemExit(f"ERROR: {out.name} exceeds {limit_kb} KB limit ({size_kb:.1f} KB)")


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: subset-font.py <path/to/LongCang-Regular.ttf>", file=sys.stderr)
        return 1
    src = Path(sys.argv[1])
    if not src.exists():
        print(f"Font not found: {src}", file=sys.stderr)
        return 1

    doctor_text = collect_files(
        ["src/proto/ClipboardDrawer.tsx", "src/ui/forecast.ts"],
        include_levels=True,
    )
    run_subset(src, OUT_DOCTOR, doctor_text, limit_kb=250.0)

    archive_text = collect_files(
        [
            "src/ui/tips.ts",
            "src/ui/review.ts",
            "src/ui/coach.ts",
            "src/ui/forecast.ts",
            "src/proto/ArchiveBookModal.tsx",
        ],
        include_levels=True,
    )
    run_subset(src, OUT_ARCHIVE, archive_text, limit_kb=None)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
