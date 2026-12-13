#!/usr/bin/env python3
"""打包本仓库的持久模块；输出 ZIP 可直接在 aidebug 管理器导入。"""
import json
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parents[1]


def main():
    output = ROOT / "dist"
    output.mkdir(exist_ok=True)
    # 清理本仓库上一版生成的两个包，避免被误当作本版示例发布。
    for name in ("aidebug-demo-observer.zip", "aidebug-demo-companion.zip"):
        (output / name).unlink(missing_ok=True)
    for name in ("open-activity", "root-companion"):
        source = ROOT / name
        metadata = json.loads((source / "module.json").read_text(encoding="utf-8"))
        target = output / (metadata["id"] + ".zip")
        with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
            files = ["module.json", metadata["entry"], "disable"]
            if (source / "root.js").is_file():
                files.append("root.js")
            for name in files:
                archive.write(source / name, name)
        print(target)


if __name__ == "__main__":
    main()
