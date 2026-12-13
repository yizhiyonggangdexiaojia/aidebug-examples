#!/usr/bin/env python3
"""检查源码语法、模块结构和 Markdown 本地链接；不连接设备。"""
import ast
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
EXAMPLES = ("open-activity", "root-companion", "rpc")
PLUGINS = ("root-manager", "hide-my-app-list", "ssl-writer")


def main():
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
            assert metadata["apps"] == {}, "插件作用域应由使用方手动选择"
        if metadata.get("webui"):
            assert (source / metadata["webui"]).is_file()
    assert (ROOT / "plugin/root-manager/mount/.keep").is_file()
    assert (ROOT / "plugin/hide-my-app-list/java/QueryFilter.java").is_file()
    assert (ROOT / "plugin/hide-my-app-list/sepolicy.rule").is_file()
    documents = [ROOT / "README.md", ROOT / "demo-app/README.md"]
    for directory in ("example", "plugin"):
        documents.extend((ROOT / directory).rglob("*.md"))
    for path in documents:
        text = path.read_text(encoding="utf-8")
        for link in re.findall(r"\[[^\]]*\]\(([^)]+)\)", text):
            if "://" in link or link.startswith("#"): continue
            assert (path.parent / link.split("#")[0]).exists(), (path, link)
    print("PASS 3 examples + 3 plugins: syntax, metadata, editor references and documentation links")


if __name__ == "__main__":
    main()
