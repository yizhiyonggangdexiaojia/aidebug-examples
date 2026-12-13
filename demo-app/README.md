# 演示 App

包名是 `dev.aidebug.examples.demo`，Native 库是 `libaidebug_demo.so`。
App 没有网络、存储和 root 权限请求，也没有持久化用户数据。

页面每两秒运行 `javaAdd(7, 5)` 和 JNI `nativeAdd(7, 5)`。两者初始结果都是 `12`；
JNI 最终调用独立导出的 `demo_add`。页面进入后台时停止定时调用。
两个 Native 入口按 32 字节对齐，为 aidebug 的 16/20 字节入口补丁保留空间，
避免极短的加法函数与紧邻的 JNI 桥被同一补丁覆盖。
`javaAdd` 同时更新一个可见的调用计数，避免演示方法被编译成只有 8 字节的极短入口；
界面中的调用次数来自这个计数。

可以直接下载 GitHub Releases 的 `aidebug-demo.apk`，也可以从仓库根目录构建：

```bash
python3 tools/build_demo.py --sdk /path/to/android-sdk
adb -s "$SERIAL" install -r dist/aidebug-demo.apk
```

构建需要 Python 3.9+、JDK 17+、Android SDK（platform 34 或更高、build-tools）
以及带 ARM64 编译器的 Android NDK。脚本支持 macOS / Linux，优先读取
`ANDROID_SDK_ROOT` / `ANDROID_HOME` 和 `ANDROID_NDK_HOME`，也可用 `--sdk`、
`--ndk` 指定。

构建目录和开发签名密钥位于系统临时目录，APK 位于 `dist/`。不同电脑默认生成
不同开发签名，跨电脑覆盖安装可能需要先卸载旧演示 App。不要把这个开发签名
当成 aidebug 管理器的签名或授权凭据。
