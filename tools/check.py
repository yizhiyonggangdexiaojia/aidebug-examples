#!/usr/bin/env python3
"""检查源码语法、模块结构和 Markdown 本地链接；不连接设备。"""
import ast
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tarfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = ("open-activity", "root-companion", "rpc")
PLUGINS = ("root-manager", "hide-my-app-list", "ssl-writer", "gms-prop-spoof",
           "open-activity-hook")


def check_sdks():
    sdk = ROOT / "sdk"
    wheels = list(sdk.glob("aidebug-*-py3-none-any.whl"))
    packages = list(sdk.glob("aidebug-*.tgz"))
    assert len(wheels) == len(packages) == 1, "sdk/ 应保留当前版本的两个 SDK 包"
    wheel, = wheels
    package, = packages
    hashes = {}
    for line in (sdk / "SHA256SUMS").read_text(encoding="utf-8").splitlines():
        digest, name = line.split()
        assert Path(name).name == name and name not in hashes
        assert hashlib.sha256((sdk / name).read_bytes()).hexdigest() == digest, name
        hashes[name] = digest
    assert set(hashes) == {wheel.name, package.name}
    with tarfile.open(package) as archive:
        assert all(item.isfile() for item in archive)
        metadata = json.load(archive.extractfile("package/package.json"))
        version = metadata["version"]
        assert package.name == f"aidebug-{version}.tgz"
        assert metadata["bin"]["aidebug"] == "bin/aidebug.js"
        assert "package/bin/aidebug.js" in archive.getnames()
        assert "package/src/host/cli.js" in archive.getnames()
        for name in ("index.d.ts", "aidebug.d.ts"):
            assert archive.extractfile("package/types/" + name).read() == (
                ROOT / "types" / name).read_bytes(), name
    assert json.loads((ROOT / "package.json").read_text())["devDependencies"]["aidebug"] == (
        "file:sdk/" + package.name)
    assert wheel.name == f"aidebug-{version}-py3-none-any.whl"
    with zipfile.ZipFile(wheel) as archive:
        assert archive.testzip() is None
        entries = archive.namelist()
        assert not any("/prebuilt/" in name or name.endswith((".so", ".apk")) for name in entries)
        assert "aidebug/cli.py" in entries and "aidebug/mcp_client.py" in entries
        metadata = archive.read(f"aidebug-{version}.dist-info/METADATA").decode()
        assert "\nVersion: " + version + "\n" in metadata
        entry_points = archive.read(f"aidebug-{version}.dist-info/entry_points.txt").decode()
        assert "aidebug = aidebug.cli:main" in entry_points


def main():
    check_sdks()
    for directory in ("example", "tools"):
        for path in (ROOT / directory).rglob("*.py"):
            ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    for directory in ("example", "plugin"):
        for path in (ROOT / directory).rglob("*.js"):
            subprocess.run(["node", "--check", str(path)], check=True)
            text = path.read_text(encoding="utf-8")
            assert not re.search(r"\bsend\s*\(", text), "使用 console.log 输出：" + str(path)
            for reference in re.findall(r'<reference path="([^"]+)"', text):
                assert (path.parent / reference).is_file(), (path, reference)
    modules = [ROOT / "example" / name for name in EXAMPLES[:2]]
    modules.extend(ROOT / "plugin" / name for name in PLUGINS)
    for source in modules:
        metadata = json.loads((source / "module.json").read_text(encoding="utf-8"))
        assert re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,126}", metadata["id"])
        (source / metadata["entry"]).resolve().relative_to(source)
        assert (source / metadata["entry"]).is_file()
        assert (source / "disable").is_file(), "模块应默认关闭"
        if source.parent.name == "example":
            assert set(metadata["apps"]) == {"dev.aidebug.examples.demo"}
            assert metadata["apps"]["dev.aidebug.examples.demo"]["mode"] == "spawn"
        else:
            # 原模块的 apps 只作为推荐项展示，实际作用域由使用方手动保存。
            for process, target in metadata.get("apps", {}).items():
                assert re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9._:$-]{0,126}", process)
                assert target["mode"] in ("spawn", "attach")
        if metadata.get("webui"):
            assert (source / metadata["webui"]).is_file()
    assert (ROOT / "plugin/root-manager/mount/.keep").is_file()
    assert (ROOT / "plugin/hide-my-app-list/java/QueryFilter.java").is_file()
    assert (ROOT / "plugin/hide-my-app-list/sepolicy.rule").is_file()
    documents = [ROOT / "README.md", ROOT / "demo-app/README.md"]
    for directory in ("example", "plugin", "sdk"):
        documents.extend((ROOT / directory).rglob("*.md"))
    for path in documents:
        text = path.read_text(encoding="utf-8")
        for link in re.findall(r"\[[^\]]*\]\(([^)]+)\)", text):
            if "://" in link or link.startswith("#"): continue
            assert (path.parent / link.split("#")[0]).exists(), (path, link)
    print(f"PASS {len(EXAMPLES)} examples + {len(PLUGINS)} plugins: "
          "syntax, metadata, editor references and documentation links")
    print("PASS packaged Python/Node SDKs: SHA-256, CLI entry points and current declarations")


if __name__ == "__main__":
    main()
