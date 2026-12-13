# RPC：Python / Node

[agent.js](agent.js) 在 Android 目标进程中定义 `rpc.exports`；
[python.py](python.py) 和 [node.js](node.js) 在电脑上调用同一份脚本。
安装 SDK 和演示 App 的命令见[根目录说明](../../README.md)。

## 运行

先在管理 App 中关闭演示 App 作用域的持久模块，保留 aidebug 服务运行。
任选一个客户端：

```bash
.venv/bin/python example/rpc/python.py --serial "$SERIAL"
node example/rpc/node.js --serial "$SERIAL"
```

两个客户端都执行完整流程：

1. 创建 Session 并 `open()`，默认使用 spawn。
2. 创建脚本、订阅 `message`、加载脚本，随后恢复暂停的 App。
3. 调用 `add(7, 5)`、`echo("hello")`、`pid()` 并核对返回值。
4. 调用 `emit()`，等待收到 `console.log` 输出的 `rpc-message` 日志。
5. 卸载、移除脚本，关闭自己的 Session。

## 核对结果

预期包含：

```text
Session: <实际 PID> <实际状态>
Log: rpc-ready <实际 PID>
Log: rpc-message <实际 PID>
add(7, 5) = 12
RPC round-trip complete
```

`add` 是在目标进程 JS 运行时执行的加法；`pid()` 返回目标 App 的实际 PID。
客户端不仅核对 RPC 返回值，也等待日志送达，超时会报错。
脚本统一使用 `console.log`，SDK 的 `message` 回调中收到的是
`type: "log"`、文本位于 `message` 字段的事件。

已有运行中的演示 App 可以 attach：

```bash
adb -s "$SERIAL" shell am start -n dev.aidebug.examples.demo/.MainActivity
.venv/bin/python example/rpc/python.py --serial "$SERIAL" --attach
node example/rpc/node.js --serial "$SERIAL" --attach
```

Python 使用 `with Session(...)` 关闭会话；进入 `with` 后仍需显式 `open()`。
Node 使用 `try/finally` 和 `await session.close()`。
两者只清理自己的脚本和会话，不调用全局 `detachAll()`。

## 命令行 spawn

直接加载同一份 RPC 脚本：

```bash
.venv/bin/aidebug run -d "$SERIAL" -p dev.aidebug.examples.demo \
  --spawn -l example/rpc/agent.js
```

使用 Node SDK 时，将 `.venv/bin/aidebug` 换成 `./node_modules/.bin/aidebug`。
在 `aidebug>` 提示符中输入：

```javascript
script.exports.add(7, 5)
script.exports.echo("hello")
script.exports.pid()
script.exports.emit()
```

前两个调用应返回 `12` 和 `hello`，`pid()` 返回目标 App PID，
`emit()` 输出 `rpc-message`。输入 `%exit` 清理本会话脚本并退出。
