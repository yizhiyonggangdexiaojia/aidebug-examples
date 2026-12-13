#!/usr/bin/env python3
"""打包本仓库的持久模块；输出 ZIP 可直接在 aidebug 管理器导入。"""
import json
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parents[1]


def main():
    output = ROOT / "dist"
    output.mkdir(exist_ok=True)
    for source in sorted((ROOT / "modules").iterdir()):
        if not source.is_dir(): continue
        metadata = json.loads((source / "module.json").read_text(encoding="utf-8"))
        target = output / (metadata["id"] + ".zip")
        with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
            for path in sorted(source.rglob("*")):
                if path.is_file():
                    archive.write(path, path.relative_to(source).as_posix())
        print(target)


if __name__ == "__main__":
    main()
