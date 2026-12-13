# 进程、会话与脚本

aidebug 的设备管理 App 负责激活、安装运行组件、管理持久模块和启动服务。
电脑上的 SDK / CLI 通过 ADB 连接服务，再在目标进程内运行 JavaScript。

```mermaid
flowchart LR
    host["电脑：SDK / CLI / MCP"] -->|"启动与管理，经 ADB"| service["手机：aidebug 服务"]
    service -->|"建立与管理"| agent["目标 App：Agent"]
    host -->|"脚本与 RPC 会话，经 ADB"| agent
    agent --> script["JavaScript 脚本"]
    script -->|"调用 / Hook"| methods["Native / Java 方法"]
```

`scripts/` 在目标进程里运行，可以访问 `Process`、`Memory`、`Module`、`Java`、
`Interceptor` 和 `rpc.exports`。它们没有 Node 的 `require` 或 Python 环境。
`clients/` 在电脑上运行，通过 `Script` 句柄加载脚本和调用其导出。

## spawn 与 attach

- **spawn**：重新启动目标 App，在启动阶段建立会话。SDK 的 `open()` 返回后仍需
  加载脚本并 `resume()`；CLI 会替你处理这个顺序。适合观察启动过程。
  此时 App 自己的类和 Native 库可能还没加载；03 用系统 Activity 回调，04–05 在 App 启动后显式安装 Hook。
- **attach**：连接已经运行的进程。必须先启动 App，早于连接的调用不会被补录。
- **reuse**：复用已存在的代理和管理通道，适合已经配置的调试环境。入门先使用
  spawn 或 attach。

对 `system_server` 使用 attach；它不是需要重新启动的普通 App。此仓库的脚本
都以演示 App 为目标，不修改系统服务。

## Hook 的两种回调

Native `onEnter(args)` 中的参数是 `NativePointer` 数组，需要按函数签名解释：
`args[0].toInt32()`、`args[1].readUtf8String()` 等。`onLeave(retval)` 可用
`retval.replace(newValue)` 修改返回值。

Java `onEnter(left, right)` 接收展开后的 Java 参数。`onLeave(result, args)`
接收返回值和可选的原参数数组；返回新值即可修改结果。示例显式选择
`overload('int', 'int')`，避免把其他重载也一起挂接。

Java 类包装调用已 Hook 的方法时，当前实现会调用原方法副本，供脚本安全地调用
原逻辑。因此，05 要看 App 自己发起的调用、Hook 消息和界面中的 `112`；
不要用脚本里的 `Demo.javaAdd(7, 5)` 返回值判断 Hook 是否生效。

## 生命周期

脚本加载时安装 Hook，卸载时撤销属于该脚本的 Hook。结束会话只清理自己的资源，
不代表目标 App 被关闭，也不等于关闭其他客户端或持久模块。

本仓库的客户端用 `with` 或 `finally` 确保关闭。借来的目标内存不能由
`Memory.free()` 释放；示例只释放自己分配的内存。
