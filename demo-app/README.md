# 演示 App

包名是 `dev.aidebug.examples.demo`，Native 库是 `libaidebug_demo.so`。
App 没有网络、存储和 root 权限请求，也没有持久化用户数据。

页面提供两个操作：“读取 /proc/self/status”通过 JNI 调用真实的
`libc open/read/close`，显示当前 App 进程的状态；“重建 Activity”调用
`Activity.recreate()`，再次触发 `onCreate`。初次打开页面也会读取一次文件。
Native 端按实际读取长度分配文本缓冲区，完成后释放内存并关闭 FD。

这一个 App 同时用于 Hook、Root Companion 和 RPC 三个例子。
Companion 的输出写入 Android 日志；RPC 的输出在电脑端客户端显示。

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
