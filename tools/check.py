#!/usr/bin/env python3
"""检查源码语法、模块结构和 Markdown 本地链接；不连接设备。"""
import ast
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]


def main():
    for directory in ("clients", "tools"):
        for path in (ROOT / directory).glob("*.py"):
            ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    for directory in ("scripts", "clients", "modules"):
        for path in (ROOT / directory).rglob("*.js"):
            subprocess.run(["node", "--check", str(path)], check=True)
    for source in (ROOT / "modules").iterdir():
        if not source.is_dir(): continue
        metadata = json.loads((source / "module.json").read_text(encoding="utf-8"))
        assert re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,126}", metadata["id"])
        assert (source / metadata["entry"]).is_file()
        assert (source / "disable").is_file(), "示例模块应默认关闭"
        assert set(metadata["apps"]) == {"dev.aidebug.examples.demo"}
    for path in [ROOT / "README.md", *(ROOT / "docs").glob("*.md"), ROOT / "demo-app/README.md"]:
        text = path.read_text(encoding="utf-8")
        for link in re.findall(r"\[[^\]]*\]\(([^)]+)\)", text):
            if "://" in link or link.startswith("#"): continue
            assert (path.parent / link.split("#")[0]).exists(), (path, link)
    print("PASS Python / JavaScript syntax, module structure and local documentation links")


if __name__ == "__main__":
    main()
