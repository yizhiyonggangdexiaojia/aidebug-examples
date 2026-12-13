#!/usr/bin/env python3
"""编译 HMA 的 Java 过滤器，将 DEX 内嵌到可独立导入的模块 ZIP。"""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "plugin/hide-my-app-list"


def default_sdk():
    return Path(os.environ.get("ANDROID_SDK_ROOT") or os.environ.get("ANDROID_HOME") or
                Path.home() / "Library/Android/sdk")


def version(path):
    return tuple(int(value) for value in re.findall(r"\d+", path.name))


def compile_module(source, sdk):
    platforms = sorted((sdk / "platforms").glob("android-*"), key=version)
    platforms = [path for path in platforms
                 if version(path) >= (34,) and (path / "android.jar").is_file()]
    tools = sorted((sdk / "build-tools").glob("*"), key=version)
    tools = [path for path in tools
             if version(path) >= (35,) and (path / "lib/d8.jar").is_file()]
    if not platforms or not tools:
        raise RuntimeError("HMA 需要 Android SDK platform 34+ 和 build-tools 35+；请设置 ANDROID_SDK_ROOT")
    for command in ("javac", "java"):
        if not shutil.which(command):
            raise RuntimeError("HMA 构建缺少 JDK 工具：" + command)
    java_source = (source / "java/QueryFilter.java").read_text(encoding="utf-8")
    name = "QueryFilter_" + hashlib.sha256(java_source.encode("utf-8")).hexdigest()[:12]
    android = platforms[0] / "android.jar"
    with tempfile.TemporaryDirectory(prefix="aidebug-hma-") as temporary:
        build = Path(temporary)
        classes, dex = build / "classes", build / "dex"
        classes.mkdir()
        dex.mkdir()
        java = build / (name + ".java")
        java.write_text(java_source.replace("QueryFilter", name), encoding="utf-8")
        subprocess.run(["javac", "--release", "8", "-cp", str(android), "-d", str(classes),
                        str(java)], check=True)
        compiled = sorted((classes / "dev/aidebug/hma").glob(name + "*.class"))
        if not compiled:
            raise RuntimeError("HMA Java 编译未生成过滤器类")
        subprocess.run(["java", "-cp", str(tools[-1] / "lib/d8.jar"), "com.android.tools.r8.D8",
                        "--lib", str(android), "--min-api", "26", "--output", str(dex),
                        *map(str, compiled)], check=True)
        payload = {"name": "dev.aidebug.hma." + name,
                   "dex": base64.b64encode((dex / "classes.dex").read_bytes()).decode("ascii")}
    return ("var __HMA_JAVA_HELPER__ = " + json.dumps(payload) + ";\n" +
            (source / "module.js").read_text(encoding="utf-8"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sdk", type=Path, default=default_sdk())
    parser.add_argument("--output", type=Path, default=ROOT / "dist/hide-my-app-list.zip")
    args = parser.parse_args()
    from package_modules import package_module
    package_module(SOURCE, args.output, compile_module(SOURCE, args.sdk))


if __name__ == "__main__":
    main()
