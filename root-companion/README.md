# Root Companion

[module.js](module.js) 在演示 App 进程中执行，
[root.js](root.js) 在本次连接创建的独立 root 进程中执行。这个例子演示完整生命周期：

1. `connectCompanion()` 创建 root 进程，等待 `root.js` 初始化完成。
2. 连续两次 `execJS('rootIdentity()')`，核对 PID / UID 和同一连接的 JS 状态。
3. root 端通过 `NativeFunction` 调用 `getpid`、`getuid`、`strlen`，
   并用 `Memory.allocUtf8String` 分配和释放 Native 内存。
4. `Root.exec('id -u')` 取得 shell 结果，`Root.open` 读取该 root 进程
   `/proc/self/status` 的前 512 字节，并在 `finally` 中关闭文件 FD。
5. App 端在 `finally` 中调用 `companion.close()`，等待子进程退出、服务回收和通信 FD 关闭。

## 运行

按[根目录说明](../README.md)准备环境，关闭上一个 Hook 模块，然后导入
`aidebug-root-companion.zip`，选择演示 App `dev.aidebug.examples.demo`
作用域和 `spawn` 模式，手动开启。完全停止演示 App 后重新打开，模块会在启动时
同步完成上面的工作，再放行 App。

模块在手机上独立工作，无需电脑常驻。查看日志：

```bash
adb -s "$SERIAL" logcat -s aidebug-root-companion:I
```

此模块需要通过管理 App 的模块作用域链路加载。把 `module.js` 当作普通
CLI 脚本加载不会建立相同的 Companion 环境。

## 命令行同步并以 spawn 启动

安装[根目录说明](../README.md)中的 Node SDK，关闭上一个 Hook 模块，
保留设备上的 aidebug 服务运行。从本仓库根目录执行：

```bash
./node_modules/.bin/aidebug module install root-companion
./node_modules/.bin/aidebug module bind dev.aidebug.examples.demo \
  aidebug-root-companion --mode spawn
./node_modules/.bin/aidebug module enable aidebug-root-companion
./node_modules/.bin/aidebug module sync -d "$SERIAL"
adb -s "$SERIAL" shell am force-stop dev.aidebug.examples.demo
adb -s "$SERIAL" shell am start -n dev.aidebug.examples.demo/.MainActivity
```

`install` 安装本地模块目录，`bind --mode spawn` 配置启动作用域，`enable`
显式开启模块，`sync` 将模块（包括 `root.js`）和作用域同步到设备。
随后 `am start` 触发 App 启动，设备服务在 spawn 阶段执行 `module.js`；
`connectCompanion()` 创建 root 进程，等同步工作和显式关闭完成后再放行 App。

这里使用 `./node_modules/.bin/aidebug`，因为 Python CLI 目前不提供
`module` 子命令。普通 `run --spawn -l root-companion/module.js` 和
宿主 `module run` 均不负责建立此模块的 Companion 上下文。

## 核对结果

第一条 JSON 日志包含 `targetPid`、`first`、`second`、`shell` 和 `rootStatus`：

| 字段 | 预期 |
| --- | --- |
| `first.uid` / `first.nativeUid` | 都为 `0` |
| `first.pid` / `first.nativePid` / `second.pid` | 同一个独立 root PID，与 `targetPid` 不同 |
| `first.sequence` / `second.sequence` | `1` / `2`，说明两次调用复用同一份 JS 状态 |
| `first.nativeLength` | `11`，来自原生 `strlen("root-native")` |
| `shell.code` / `shell.output` | `0` / `"0\n"` |
| `rootStatus` | root 进程自己的状态文本 |

随后应出现关闭日志：

```text
{"rootPid":<实际 PID>,"closed":true,"fd":-1}
```

再次完全停止并启动演示 App，会建立新连接和新的 root PID。
这里用完就显式关闭，不留下常驻 root 进程；只有持有连接时，该进程才负责处理
本次连接提交的 JS。`execJS` 同步返回结果，普通 JS 异常会抛给调用方。

`Root` 是 aidebug 提供的辅助 API，与 `NativeFunction` 等基础能力并存。
root 端的模块地址、指针和内存属于 root 进程，不能拿 App 指针直接访问 App 内存。
