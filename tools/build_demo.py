#!/usr/bin/env python3
"""用 Android SDK / NDK 构建演示 App；不需要 Gradle。"""
import argparse
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]


def version(path):
    return tuple(int(value) for value in re.findall(r"\d+", path.name))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sdk", type=Path, default=Path(os.environ.get("ANDROID_SDK_ROOT") or
        os.environ.get("ANDROID_HOME") or Path.home() / "Library/Android/sdk"))
    parser.add_argument("--ndk", type=Path, default=None)
    parser.add_argument("--output", type=Path, default=ROOT / "dist/aidebug-demo.apk")
    args = parser.parse_args()
    tools = sorted((args.sdk / "build-tools").glob("*"), key=version)
    platforms = sorted((args.sdk / "platforms").glob("android-*"), key=version)
    platforms = [path for path in platforms if version(path) >= (34,) and (path / "android.jar").is_file()]
    if not tools or not platforms:
        parser.error("需要 Android SDK build-tools 和 platform 34 或更高版本")
    android = platforms[0] / "android.jar"
    build_tools = tools[-1]
    ndk = args.ndk or (Path(os.environ["ANDROID_NDK_HOME"]) if os.environ.get("ANDROID_NDK_HOME") else None)
    if ndk is None:
        choices = sorted((args.sdk / "ndk").glob("*"), key=version)
        if not choices: parser.error("需要 Android NDK；可用 --ndk 指定")
        ndk = choices[-1]
    compilers = sorted((ndk / "toolchains/llvm/prebuilt").glob("*/bin/aarch64-linux-android26-clang"))
    if not compilers: parser.error("NDK 中未找到 Android ARM64 编译器")
    for tool in ("javac", "java", "keytool"):
        if not shutil.which(tool): parser.error("缺少 JDK 工具：" + tool)

    def run(command):
        subprocess.run([str(item) for item in command], check=True)

    with tempfile.TemporaryDirectory(prefix="aidebug-example-app-") as temporary:
        stage = Path(temporary)
        classes, dex = stage / "classes", stage / "dex"
        classes.mkdir(); dex.mkdir()
        library = stage / "libaidebug_demo.so"
        run([compilers[0], "-shared", "-fPIC", "-O2", "-Wall", "-Wextra", "-Werror",
             "-fvisibility=hidden", "-Wl,--no-undefined", "-Wl,-z,max-page-size=16384",
             ROOT / "demo-app/native/demo.c", "-o", library])
        run([compilers[0].parent / "llvm-strip", "--strip-unneeded", library])
        run(["javac", "--release", "8", "-classpath", android, "-d", classes,
             *sorted((ROOT / "demo-app/java").rglob("*.java"))])
        run(["java", "-cp", build_tools / "lib/d8.jar", "com.android.tools.r8.D8",
             "--lib", android, "--min-api", "26", "--output", dex, *classes.rglob("*.class")])
        base = stage / "base.apk"
        run([build_tools / "aapt2", "link", "-o", base, "-I", android,
             "--manifest", ROOT / "demo-app/AndroidManifest.xml"])
        with zipfile.ZipFile(base, "a", zipfile.ZIP_DEFLATED) as apk:
            apk.write(dex / "classes.dex", "classes.dex")
            apk.write(library, "lib/arm64-v8a/libaidebug_demo.so")
        aligned = stage / "aligned.apk"
        run([build_tools / "zipalign", "-f", "4", base, aligned])
        key_dir = Path(tempfile.gettempdir()) / "aidebug-example-signing"
        key_dir.mkdir(mode=0o700, exist_ok=True)
        keystore = key_dir / "debug.jks"
        if not keystore.is_file():
            run(["keytool", "-genkeypair", "-keystore", keystore, "-alias", "demo",
                 "-storepass", "android", "-keypass", "android", "-keyalg", "RSA",
                 "-keysize", "2048", "-validity", "10000", "-dname", "CN=aidebug Demo"])
        args.output.parent.mkdir(parents=True, exist_ok=True)
        run([build_tools / "apksigner", "sign", "--ks", keystore, "--ks-key-alias", "demo",
             "--ks-pass", "pass:android", "--key-pass", "pass:android", "--out", args.output, aligned])
        run([build_tools / "apksigner", "verify", args.output])
    print(args.output.resolve())


if __name__ == "__main__":
    main()
