# RPC：Python / Node

[agent.js](agent.js) 在 Android 目标进程中定义 `rpc.exports`；
[python.py](python.py) 和 [node.js](node.js) 在电脑上调用同一份脚本。
安装 SDK 和演示 App 的命令见[根目录说明](../../README.md)。

## 运行

Python SDK 支持 `spawn`、`attach` 和 `reuse`。默认从启动阶段加载：

```bash
.venv/bin/python example/rpc/python.py --serial "$SERIAL"
```

默认 `spawn` 会启动并暂停演示 App，加载 `agent.js` 后调用 `resume()` 放行。
观察已有进程使用 `--mode attach`；连接已有端点使用 `--mode reuse`。
`-v` 显示实际 SDK 启动和连接日志。

Node SDK 当前支持 `reuse`。先按下面的 Python CLI 命令打开并保持会话，
再在另一个终端执行：

```bash
node example/rpc/node.js --serial "$SERIAL"
```

两个客户端都执行完整流程：

1. 创建 Session 并 `open()`；Python 按所选模式启动、注入或连接，Node 连接已有端点。
2. 创建脚本、订阅 `message`、加载脚本；Python 的暂停会话在加载后 `resume()`。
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
Python 的 `spawn` 先打印 `paused` 状态，加载后还会打印 `Resumed: <PID> running`。
客户端不仅核对 RPC 返回值，也等待日志送达，超时会报错。
脚本统一使用 `console.log`，SDK 的 `message` 回调中收到的是
`type: "log"`、文本位于 `message` 字段的事件。

Python 使用 `with Session(...)` 关闭会话；进入 `with` 后仍需显式 `open()`。
Node 使用 `try/finally` 和 `await session.close()`。
两者只清理自己的脚本和会话，不调用全局 `detachAll()`。

## 命令行连接

Python CLI 从启动阶段加载，加载后自动放行：

```bash
.venv/bin/aidebug run -d "$SERIAL" -p dev.aidebug.examples.demo \
  --spawn -l example/rpc/agent.js
```

Python 也支持 `--attach`、`--reuse` 和 `-v`。Node CLI 使用已有端点：

```bash
./node_modules/.bin/aidebug run -d "$SERIAL" -p dev.aidebug.examples.demo \
  --reuse -l example/rpc/agent.js
```

两个 CLI 随各自的当前 SDK 安装包交付，安装命令见
[sdk/README.md](../../sdk/README.md)。
在 `aidebug>` 提示符中输入：

```javascript
script.exports.add(7, 5)
script.exports.echo("hello")
script.exports.pid()
script.exports.emit()
```

前两个调用应返回 `12` 和 `hello`，`pid()` 返回目标 App PID，
`emit()` 输出 `rpc-message`。输入 `%exit` 清理本会话脚本并退出。
