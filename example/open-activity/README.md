# open + Activity Hook

一个模块同时观察 Native 和 Java 调用。[module.js](module.js) 先启用
`TextShadow`，再安装 `libc.so!open` 和
`android.app.Activity.onCreate(android.os.Bundle)` 两个 Hook。
参数、返回值和 App 行为保持原样，只记录调用。

## 运行

1. 按[根目录说明](../../README.md)安装管理 App、运行组件和演示 App，启动服务。
2. 在管理 App 中启用内核框架，再点击加载内置 `xiaojia-hide`。
3. 导入 Release 的 `aidebug-open-activity.zip`，选择
   `dev.aidebug.examples.demo` 作用域和 `spawn` 模式，手动开启模块。
4. 完全停止演示 App 后重新打开。页面初次打开会读取一次 `/proc/self/status`；
   点击“读取 /proc/self/status”会再调用一次 `open/read/close`，
   点击“重建 Activity”会重新执行 `onCreate` 并读取文件。

无需电脑也能运行此模块。需要查看 Android 日志时，在电脑执行：

```bash
adb -s "$SERIAL" logcat -s aidebug-open-activity:I
```

保留日志窗口，再在手机打开演示 App。也可以从另一个终端重新启动：

```bash
adb -s "$SERIAL" shell am force-stop dev.aidebug.examples.demo
adb -s "$SERIAL" shell am start -n dev.aidebug.examples.demo/.MainActivity
```

## 命令行 spawn

安装[根目录说明](../../README.md)中的 Python SDK，启用内核框架并加载 `xiaojia-hide`。
关闭演示 App 作用域的持久模块后，从本仓库根目录执行：

```bash
.venv/bin/aidebug run -d "$SERIAL" -p dev.aidebug.examples.demo \
  --spawn -l example/open-activity/module.js
```

Node SDK 的对应命令：

```bash
./node_modules/.bin/aidebug run -d "$SERIAL" -p dev.aidebug.examples.demo \
  --spawn -l example/open-activity/module.js
```

任选一个即可。`--spawn` 重启 App，在暂停阶段安装 Hook，然后恢复运行。
终端会输出脚本消息并进入 `aidebug>`；在 App 上点击两个按钮观察日志，
输入 `%exit` 卸载本会话脚本并退出。此方式无需导入模块 ZIP。

## 核对结果

预期日志格式：

```text
Hooks installed: libc.so!open, Activity.onCreate(Bundle), textShadow=on
Activity.onCreate: dev.aidebug.examples.demo.MainActivity
open("/proc/self/status", 0) = <实际 FD>
```

`open` 的 `onEnter` 保存路径和 flags，`onLeave` 记录返回 FD。
Java 回调通过 `this.receiver.getClass()` 获取实际 Activity 类名，并释放临时 Java 引用。
App 的其他 `open` 调用也会出现在日志中。

模块在 spawn 阶段安装 Hook，不使用固定延迟或硬编码函数地址。
若 `TextShadow.enable()` 失败，应核对内核框架、KPM 加载状态和许可，不能据此认定
Hook 已安装。关闭模块后完全停止并重开 App，后续进程不再安装这两个 Hook。
