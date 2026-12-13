# aidebug 使用示例

`example/` 放三个完整使用示例，共用一个演示 App；`plugin/` 放 Root Manager、
HMA 和 SSL Writer 的完整插件源码。两组目录都可以独立学习和构建。

| 例子 | 做什么 | 入口 |
| --- | --- | --- |
| [open + Activity Hook](example/open-activity/README.md) | 在同一个模块中 Hook `libc.so!open` 和 `Activity.onCreate(Bundle)` | CLI `run --spawn` 或手机导入模块 |
| [Root Companion](example/root-companion/README.md) | 在独立 root 进程中执行 `ls /data/local/tmp`，打印结果并关闭连接 | Node CLI 同步 spawn 模块，或手机导入模块 |
| [RPC](example/rpc/README.md) | Python 和 Node 调用同一份 `rpc.exports`，接收消息并清理会话 | 电脑运行 `example/rpc/python.py` 或 `example/rpc/node.js` |
| [Root Manager](plugin/root-manager/README.md) | 在所选 App 的私有挂载视图中提供 `/system/bin/su` | 手机模块 |
| [Hide My App List（HMA）](plugin/hide-my-app-list/README.md) | 按调用方规则过滤应用列表与包可见性 | `system_server` attach 模块 + WebUI |
| [SSL Writer](plugin/ssl-writer/README.md) | 从 TLS 明文边界记录 HTTP/1、HTTP/2 请求响应，查看历史并导出 HAR | App 模块 + WebUI |

本仓库的示例与插件源码采用 MIT 许可证。GitHub Releases 同时提供 Python wheel 和 Node
SDK 安装包，包内包含配套运行组件，沿用 aidebug 的收费授权规则，不适用示例的 MIT
许可证。管理 APK 由 aidebug 发行方提供；这里不包含 Native 核心源码、激活码或资源解密密钥。

## 准备环境

需要已配置 aidebug 的 Android ARM64 设备。Hook 与 Companion 模块在手机上独立工作；
RPC 另外需要能运行 ADB 的电脑，以及 Python 3.9+ 或 Node 18+。

1. 从 aidebug 发行方获取管理 APK。在手机安装管理 App，输入有效激活码，
   再点“运行组件 → 安装／更新”，最后启动服务。
2. 从 [v0.3.1 Release](https://github.com/yizhiyonggangdexiaojia/aidebug-examples/releases/tag/v0.3.1)
   下载 `aidebug-demo.apk` 和需要的模块 ZIP。安装演示 App；它不申请联网、存储或 root 权限。
3. 导入需要的模块，选择演示 App `dev.aidebug.examples.demo` 的作用域和
   `spawn` 模式，再手动开启。五个 ZIP 都带 `disable`，导入后默认关闭。
4. Hook 示例还需在管理 App 中手动启用内核框架、加载 `xiaojia-hide`。
   `module.js` 在安装 Hook 前执行 `TextShadow.enable()`；失败会直接报告加载错误。

`xiaojia-hide` 是免导入的内置条目，加载和卸载仍由用户点击操作。
Root Manager 和 HMA 首次安装默认关闭；这三个使用示例无需开启它们。
插件的作用域和运行条件见 [plugin/README.md](plugin/README.md)。管理 App 已内置
Root Manager 与 HMA；可直接选择作用域后手动开启，也可以按插件教程构建并导入更新。

## 下载与运行

手机端模块的具体操作和预期日志见上表中的两个教程。电脑端先克隆示例并安装演示 App：

```bash
git clone https://github.com/yizhiyonggangdexiaojia/aidebug-examples.git
cd aidebug-examples
mkdir -p dist
RELEASE_URL="https://github.com/yizhiyonggangdexiaojia/aidebug-examples/releases/download/v0.3.1"
curl -fL "$RELEASE_URL/aidebug-demo.apk" -o dist/aidebug-demo.apk
adb devices -l
export SERIAL="替换成 adb devices 输出的设备序列号"
adb -s "$SERIAL" install -r dist/aidebug-demo.apk
```

Python RPC：

```bash
curl -fL "$RELEASE_URL/aidebug-0.9.0-py3-none-any.whl" -o dist/aidebug-0.9.0-py3-none-any.whl
python3 -m venv .venv
.venv/bin/python -m pip install dist/aidebug-0.9.0-py3-none-any.whl
.venv/bin/python example/rpc/python.py --serial "$SERIAL"
```

Node RPC：

```bash
curl -fL "$RELEASE_URL/aidebug-0.9.0.tgz" -o dist/aidebug-0.9.0.tgz
npm install --no-save ./dist/aidebug-0.9.0.tgz
node example/rpc/node.js --serial "$SERIAL"
```

两个客户端应输出 `add(7, 5) = 12` 和 `RPC round-trip complete`。
运行 RPC 前关闭演示 App 作用域中的持久模块，避免与模块演示混在同一进程中。

## 命令行 spawn

安装 Python SDK 后，在本仓库根目录直接启动并加载 Hook：

```bash
.venv/bin/aidebug run -d "$SERIAL" -p dev.aidebug.examples.demo \
  --spawn -l example/open-activity/module.js
```

先在管理 App 中启用内核框架、加载 `xiaojia-hide`，并关闭演示 App 作用域的
持久模块，避免重复安装同一组 Hook。
`--spawn` 重启目标，在暂停阶段加载脚本后放行 App；`run` 默认就是 spawn，
这里显式写出参数。终端输入 `%exit` 结束会话。

同样可以用 CLI 加载 RPC 脚本：

```bash
.venv/bin/aidebug run -d "$SERIAL" -p dev.aidebug.examples.demo \
  --spawn -l example/rpc/agent.js
```

在 `aidebug>` 输入 `script.exports.add(7, 5)`，应返回 `12`。
使用 Node SDK 时，将上述 `.venv/bin/aidebug` 换成 `./node_modules/.bin/aidebug`。

Companion 的命令见[命令行同步并以 spawn 启动](example/root-companion/README.md#命令行同步并以-spawn-启动)：
先用 Node CLI 安装、绑定和同步模块，再启动 App，由设备服务加载模块并建立 root 连接。

## 编辑器代码提示

仓库附带 aidebug 的类型声明，直接用 TRAE / VS Code 打开本仓库目录：

- [types/aidebug.d.ts](types/aidebug.d.ts)：运行时的 `NativeFunction`、`NativePointer`、
  `Memory`、`Module`、`Interceptor`、`Java`、`TextShadow`、`Root` 和 Companion API。
- [types/runtime.d.ts](types/runtime.d.ts)：补充 `rpc.exports` 声明。
- [types/index.d.ts](types/index.d.ts)：电脑端 Node SDK 的 `Session`、`Script` 等类型。

[jsconfig.json](jsconfig.json) 自动包含运行时声明；每个目标进程脚本也有
`reference` 注释，可以单独打开文件获得补全。
Node 客户端由 [example/rpc/jsconfig.json](example/rpc/jsconfig.json) 配置，映射到附带的 SDK 类型，
并使用 Node 类型声明，避免把目标进程与电脑端 API 混在一起。

安装编辑器辅助依赖并检查声明：

```bash
npm install
npm run check
```

这些依赖只用于编辑与检查，不会被打入设备模块。Python 按上文把 SDK 安装到
`.venv` 后，[pyrightconfig.json](pyrightconfig.json) 指向该环境，支持 `aidebug.Session` 等代码提示。
示例与插件使用 `console.log` 输出普通日志；RPC 客户端按 `log` 事件接收。
[plugin/jsconfig.json](plugin/jsconfig.json) 单独为 WebUI 提供 DOM 类型。

## 从源码构建

```bash
npm run check
python3 tools/package_modules.py
python3 tools/build_demo.py
```

输出在 `dist/`：两个示例 ZIP、三个插件 ZIP 和演示 APK。
HMA 构建需要 JDK、Android SDK platform 34+ 和 build-tools 35+，
脚本会把 [Java 过滤器](plugin/hide-my-app-list/java/QueryFilter.java) 编译为 DEX 并内嵌到模块。
演示 App 另需 NDK，要求见 [构建说明](demo-app/README.md)。
Release 同时附两个 SDK 安装包和 `SHA256SUMS`。

v0.3.0 将三个示例移入 `example/`，在 `plugin/` 增加三个完整插件，
保留 Companion 的 `ls /data/local/tmp`、代码提示与全部 spawn 命令。
本版检查了源码语法、类型声明、文档链接、五个模块 ZIP 和 HMA 的真实 DEX 构建；
演示 APK 与 SDK 安装包沿用之前发布并校验的产物。
本版尚未重新完成真机验收，教程中的日志是预期格式。
v0.3.1 修正 GitHub Actions 的 Android SDK 安装配置，分发产物与 v0.3.0 一致。
