#!/usr/bin/env python3
"""打包两个使用示例与三个插件；输出 ZIP 可在 aidebug 管理器导入。"""
import argparse
import json
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parents[1]
MODULES = ("example/open-activity", "example/root-companion", "plugin/root-manager",
           "plugin/hide-my-app-list", "plugin/ssl-writer")


def package_module(source, target, compiled_entry=None):
    metadata = json.loads((source / "module.json").read_text(encoding="utf-8"))
    files = [source / name for name in ("module.json", metadata["entry"], "disable")]
    for name in ("root.js", "sepolicy.rule"):
        if (source / name).is_file():
            files.append(source / name)
    for directory in ("mount", "webroot"):
        files.extend(path for path in sorted((source / directory).rglob("*")) if path.is_file())
    target.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
        for path in files:
            name = path.relative_to(source).as_posix()
            if name == metadata["entry"] and compiled_entry is not None:
                archive.writestr(name, compiled_entry)
            else:
                archive.write(path, name)
        fields = ("id", "name", "version", "versionCode", "author", "description")
        archive.writestr("module.prop", "\n".join(
            key + "=" + str(metadata[key]).replace("\n", " ").replace("\r", " ")
            for key in fields) + "\n")
    print(target.resolve())


def main():
    from build_hma import compile_module, default_sdk
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sdk", type=Path, default=default_sdk())
    parser.add_argument("--output-dir", type=Path, default=ROOT / "dist")
    args = parser.parse_args()
    output = args.output_dir
    output.mkdir(parents=True, exist_ok=True)
    # 清理本仓库上一版生成的两个包，避免被误当作本版示例发布。
    for name in ("aidebug-demo-observer.zip", "aidebug-demo-companion.zip"):
        (output / name).unlink(missing_ok=True)
    for name in MODULES:
        source = ROOT / name
        metadata = json.loads((source / "module.json").read_text(encoding="utf-8"))
        target = output / (metadata["id"] + ".zip")
        compiled = compile_module(source, args.sdk) if name == "plugin/hide-my-app-list" else None
        package_module(source, target, compiled)


if __name__ == "__main__":
    main()
