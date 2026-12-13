# aidebug 使用示例

通过一个演示 App 学习 aidebug：查看进程、读写内存、调用 Native 函数、安装
Native / Java Hook，再用 Python、Node 和持久模块组织脚本。

本仓库的示例代码采用 MIT 许可证。GitHub Releases 同时提供 Python wheel 和 Node
SDK 安装包，包内包含配套运行组件，沿用 aidebug 的收费授权规则，不适用示例的 MIT
许可证。管理 APK 由 aidebug 发行方提供；这里不包含 Native 核心源码、激活码或资源解密密钥。

## 快速上手

需要一台已配置 aidebug 的 Android ARM64 设备、一台能运行 ADB 的电脑，
以及 Python 3.9+；Node 示例另外需要 Node 18+。

1. 从 aidebug 发行方获取管理 APK。在手机安装管理 App，输入有效激活码，
   再点“运行组件 → 安装／更新”，最后启动服务。
2. 克隆本仓库，从 [Releases](https://github.com/yizhiyonggangdexiaojia/aidebug-examples/releases)
   下载演示 APK 和 SDK 安装包，也可以使用下面的命令。演示 App 不申请联网、存储或 root 权限。
3. 在电脑安装 Python SDK，并安装演示 App：

```bash
git clone https://github.com/yizhiyonggangdexiaojia/aidebug-examples.git
cd aidebug-examples
mkdir -p dist
RELEASE_URL="https://github.com/yizhiyonggangdexiaojia/aidebug-examples/releases/download/v0.1.0"
curl -fL "$RELEASE_URL/aidebug-0.9.0-py3-none-any.whl" -o dist/aidebug-0.9.0-py3-none-any.whl
curl -fL "$RELEASE_URL/aidebug-demo.apk" -o dist/aidebug-demo.apk
python3 -m venv .venv
.venv/bin/python -m pip install dist/aidebug-0.9.0-py3-none-any.whl
adb devices -l
export SERIAL="替换成 adb devices 输出的设备序列号"
adb -s "$SERIAL" install -r dist/aidebug-demo.apk
```

4. 启动第一个示例：

```bash
.venv/bin/aidebug run -d "$SERIAL" -p dev.aidebug.examples.demo \
  -l scripts/01-process.js
```

应看到 `process` 消息中的 PID、架构和模块信息，以及演示 App 的页面。在
`aidebug>` 提示符输入 `Process.id` 可读取当前 PID，输入 `%exit` 结束会话。
关闭调试会话会清理本会话的脚本和 Hook，App 会继续运行。

基础示例使用普通 Native / Java Hook，**不需要加载 xiaojia-hide，也不会自动
开启 TextShadow**。Root Manager 和 HMA 虽然内置在管理 App 中，首次安装仍默认
关闭，需要选择作用域并手动开启。xiaojia-hide 免导入、由用户点击“加载”，
可卸载，内置条目不可删除。

## 按顺序学习

先用 `%exit` 结束上一个会话，再加载下一个脚本。默认 spawn 会启动独立的
演示进程，让各个示例不继承前一次调试的状态。

```bash
.venv/bin/aidebug run -d "$SERIAL" -p dev.aidebug.examples.demo \
  -l scripts/02-memory.js
```

| 示例 | 学习内容 | 可以核对的结果 |
| --- | --- | --- |
| [01-process.js](scripts/01-process.js) | `Process`、`Module`、进程内脚本 | 输出实际 PID、ARM64 架构、已加载模块 |
| [02-memory.js](scripts/02-memory.js) | 分配、写入、读取、释放内存 | UTF-8 文本和整数 `42` 读回一致 |
| [03-native-call.js](scripts/03-native-call.js) | 查找导出、`NativeFunction` 与 ABI | `demo_add(7, 5) = 12` |
| [04-native-hook.js](scripts/04-native-hook.js) | `onEnter`、`onLeave`、修改 Native 返回值 | App 的 Native 结果由 `12` 变为 `112` |
| [05-java-hook.js](scripts/05-java-hook.js) | Java 类、重载、参数与返回值 | App 的 Java 结果由 `12` 变为 `112` |
| [06-rpc.js](scripts/06-rpc.js) | `rpc.exports`、请求和消息 | 通过客户端调用 `add(7, 5)` 得到 `12` |

04 和 05 将“加载脚本”和“安装 Hook”分开。看到演示 App 页面后，在控制台输入：

```javascript
script.exports.install()
script.exports.calls()
```

`install()` 成功后才会出现 `native-hook-ready` 或 `java-hook-ready` 消息，
并开始修改函数返回值。这个调用同样可以通过 SDK 的脚本导出接口完成。

`06-rpc.js` 的 `add` 是在目标进程 JS 运行时执行的加法；`03-native-call.js`
调用的才是演示 App 的 Native 函数。

演示 App 每两秒调用一次 `javaAdd(7, 5)` 和 `nativeAdd(7, 5)`，也可以点“执行一次”。
退出 Hook 会话后，下一次调用应恢复为 `12`。这里改变的是演示 App 内的实际函数
返回值，界面中的数字来自这些调用。

Native 库在演示类初始化时加载。03 在系统 `Activity.onCreate` 回调里调用 Native
函数；04 和 05 在 App 启动后由用户显式安装 Hook。没有写死地址或固定延迟猜测。

## Python 和 Node 客户端

Python 客户端会创建脚本、订阅消息、调用导出，再显式卸载和移除脚本：

```bash
.venv/bin/python clients/python-rpc.py --serial "$SERIAL"
```

默认使用 spawn，脚本加载完成后才 `resume()`。已有运行进程可以用：

```bash
adb -s "$SERIAL" shell am force-stop dev.aidebug.examples.demo
adb -s "$SERIAL" shell am start -n dev.aidebug.examples.demo/.MainActivity
.venv/bin/python clients/python-rpc.py --serial "$SERIAL" --attach
```

Node SDK 安装包也在同一个 Release 中，客户端使用相同的 `scripts/06-rpc.js`：

```bash
mkdir -p dist
curl -fL https://github.com/yizhiyonggangdexiaojia/aidebug-examples/releases/download/v0.1.0/aidebug-0.9.0.tgz \
  -o dist/aidebug-0.9.0.tgz
npm install --no-save ./dist/aidebug-0.9.0.tgz
node clients/node-rpc.js --serial "$SERIAL"
```

两个客户端应输出 `add(7, 5) = 12` 和 `RPC round-trip complete`。
它们负责关闭自己的会话，不调用影响其他脚本的全局 `detachAll()`。
当前 Python 的 `with Session(...)` 负责退出清理；进入 `with` 后仍需调用 `open()`。
Node 使用 `try/finally` 和 `await session.close()`。

## 不连接电脑时：持久模块

在 [模块教程](docs/modules.md) 中学习把脚本打包为 ZIP，在手机选择作用域和开关。

- `demo-observer`：观察演示 App 的 Activity 生命周期。
- `demo-companion`：在模块中按需连接 Root Companion，只读取 root 进程自己的
  PID / UID，使用完立即关闭。

这两个模块包都带 `disable` 标记，导入后默认关闭。选择演示 App 的作用域并手动
开启后，服务才会按作用域运行模块。结束 CLI 会话不等于停用持久模块。

## 常用说明

- [进程、会话和 Hook 的关系](docs/concepts.md)
- [安装、连接与错误排查](docs/setup.md)
- [持久模块与 Root Companion](docs/modules.md)
- [MCP 配置](docs/mcp.md)
- [从源码构建演示 App](demo-app/README.md)

检查示例的 Python / JavaScript 语法和模块结构：

```bash
python3 tools/check.py
```

本仓库中的 JS 脚本在 Android 目标进程里的 aidebug 运行时执行，不能用
`node scripts/04-native-hook.js` 代替。`clients/` 下的代码才在电脑上运行。

六个基础脚本和两个 SDK 客户端已在 Pixel 6 / Android 14 / aidebug 0.9.0 上实机验证，
包含 Native、Java 返回值修改与卸载恢复，以及 RPC 消息接收和会话清理。
两个持久模块也已通过实际导入、启用和执行验证；Root Companion 的 UID 为 `0`，
Native `getpid()` 与其 PID 一致，重复启动使用不同 PID，显式关闭后进程退出。
GitHub Actions 检查源码语法、模块结构与文档链接；设备验证需要实际 Android 环境。
