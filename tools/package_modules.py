#!/usr/bin/env python3
"""打包两个使用示例与五个插件，并同步当前 SDK 安装包和产物摘要。"""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import zipfile

ROOT = Path(__file__).resolve().parents[1]
MODULES = ("example/open-activity", "example/root-companion", "plugin/root-manager",
           "plugin/hide-my-app-list", "plugin/ssl-writer", "plugin/gms-prop-spoof",
           "plugin/open-activity-hook")


def package_module(source, target, compiled_entry=None):
    metadata = json.loads((source / "module.json").read_text(encoding="utf-8"))
    files = [source / name for name in ("module.json", metadata["entry"], "disable")]
    for name in ("root.js", "sepolicy.rule", "config.json", "pif.prop"):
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
        fields = {
            "id": metadata["id"],
            "name": metadata.get("name", metadata["id"]),
            "version": metadata.get("version", "1.0.0"),
            "versionCode": metadata.get("versionCode", 1),
            "author": metadata.get("author", "aidebug"),
            "description": metadata.get("description", "")
        }
        archive.writestr("module.prop", "\n".join(
            key + "=" + str(value).replace("\n", " ").replace("\r", " ")
            for key, value in fields.items()) + "\n")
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
    for line in (ROOT / "sdk/SHA256SUMS").read_text(encoding="utf-8").splitlines():
        digest, name = line.split()
        source = ROOT / "sdk" / name
        if hashlib.sha256(source.read_bytes()).hexdigest() != digest:
            raise ValueError("SDK 包摘要不匹配：" + name)
        target = output / name
        shutil.copyfile(source, target)
        print(target.resolve())
    artifacts = sorted(path for path in output.iterdir()
                       if path.is_file() and path.suffix in (".zip", ".apk", ".whl", ".tgz"))
    checksums = "\n".join(hashlib.sha256(path.read_bytes()).hexdigest() + "  " + path.name
                          for path in artifacts) + "\n"
    (output / "SHA256SUMS").write_text(checksums, encoding="utf-8")
    print((output / "SHA256SUMS").resolve())


if __name__ == "__main__":
    main()
