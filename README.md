# aidebug 使用示例

`example/` 放三个完整使用示例，共用一个演示 App；`plugin/` 放 Root Manager、
HMA、SSL Writer、GMS Prop Spoof 和 Open & Activity Hook 的完整插件源码。
两组目录都可以独立学习和构建。

| 例子 | 做什么 | 入口 |
| --- | --- | --- |
| [open + Activity Hook](example/open-activity/README.md) | 在同一个模块中 Hook `libc.so!open` 和 `Activity.onCreate(Bundle)` | 手机导入模块 |
| [Root Companion](example/root-companion/README.md) | 在独立 root 进程中执行 `ls /data/local/tmp`，打印结果并关闭连接 | 手机导入模块 |
| [RPC](example/rpc/README.md) | Python 和 Node 调用同一份 `rpc.exports`，接收消息并清理会话 | 电脑运行 `example/rpc/python.py` 或 `example/rpc/node.js` |
| [Root Manager](plugin/root-manager/README.md) | 在所选 App 的私有挂载视图中提供 `/system/bin/su` | 手机模块 |
| [Hide My App List（HMA）](plugin/hide-my-app-list/README.md) | 按调用方规则过滤应用列表与包可见性 | `system_server` attach 模块 + WebUI |
| [SSL Writer](plugin/ssl-writer/README.md) | 从 TLS 明文边界记录 HTTP/1、HTTP/2 请求响应，查看历史并导出 HAR | App 模块 + WebUI |
| [GMS Prop Spoof](plugin/gms-prop-spoof/README.md) | 在所选 GMS unstable / Vending 进程中应用 `pif.prop` 配置 | App 模块 + WebUI |
| [Open & Activity Hook](plugin/open-activity-hook/README.md) | 启用 TextShadow，记录 `open` 与 Activity 创建调用并显示 Toast | App 模块 |

本仓库的示例与插件源码采用 MIT 许可证。[sdk/](sdk/README.md) 保留当前
Python wheel 和 Node SDK 安装包，沿用 aidebug 的收费授权规则，不适用示例的 MIT
许可证。管理 APK 由 aidebug 发行方提供；这里不包含 Native 核心源码、激活码或资源解密密钥。

## 准备环境

需要已配置 aidebug 的 Android ARM64 设备。Hook 与 Companion 模块在手机上独立工作；
RPC 另外需要能运行 ADB 的电脑，以及 Python 3.9+ 或 Node 18+。

1. 从 aidebug 发行方获取管理 APK。在手机安装管理 App，输入有效激活码，
   再点“运行组件 → 安装／更新”，最后启动服务。
2. 从 [v0.3.2 Release](https://github.com/yizhiyonggangdexiaojia/aidebug-examples/releases/tag/v0.3.2)
   下载 `aidebug-demo.apk` 和需要的模块 ZIP。安装演示 App；它不申请联网、存储或 root 权限。
   本次 Release 包含上表五个插件，也可按下文从源码构建。
3. 导入需要的模块，选择演示 App `dev.aidebug.examples.demo` 的作用域和
   `spawn` 模式，再手动开启。模块 ZIP 都带 `disable`，导入后默认关闭。
4. Hook 示例还需在管理 App 中手动启用内核框架、加载 `xiaojia-hide`。
   `module.js` 在安装 Hook 前执行 `TextShadow.enable()`；失败会直接报告加载错误。

`xiaojia-hide` 是免导入的内置条目，加载和卸载仍由用户点击操作。
Root Manager 和 HMA 首次安装默认关闭；这三个使用示例无需开启它们。
插件的作用域和运行条件见 [plugin/README.md](plugin/README.md)。管理 App 已内置
Root Manager、HMA、GMS Prop Spoof、Open & Activity Hook 与 SSL Writer；可直接选择作用域后
手动开启，更新内置模块时在管理器中更新运行组件。

## 下载与运行

手机端模块的具体操作和预期日志见上表中的两个教程。电脑端先克隆示例并安装演示 App：

```bash
git clone https://github.com/yizhiyonggangdexiaojia/aidebug-examples.git
cd aidebug-examples
mkdir -p dist
RELEASE_URL="https://github.com/yizhiyonggangdexiaojia/aidebug-examples/releases/download/v0.3.2"
curl -fL "$RELEASE_URL/aidebug-demo.apk" -o dist/aidebug-demo.apk
adb devices -l
export SERIAL="替换成 adb devices 输出的设备序列号"
adb -s "$SERIAL" install -r dist/aidebug-demo.apk
```

当前两个 SDK 都是 **0.10.0**，按实际包内容核对，不只比较版本号。
Python SDK/CLI 支持 `spawn`、`attach`、`reuse`、`resume()`、多进程与 MCP；
普通 App 默认 `spawn`，`system_server` 默认 `attach`。Node SDK/CLI 当前支持 `reuse`。
设备组件由管理 App 安装和管理，宿主 SDK 包不包含设备 Native 二进制。

Python RPC：

```bash
python3 -m venv .venv
.venv/bin/python -m pip install --force-reinstall sdk/aidebug-0.10.0-py3-none-any.whl
.venv/bin/python example/rpc/python.py --serial "$SERIAL"
```

Python 示例默认 `spawn`：启动并暂停演示 App，先加载脚本，再调用 `resume()` 放行。
已有进程可加 `--mode attach`；已有调试端点可加 `--mode reuse`。
`-v` 显示实际启动和连接日志。即使 SDK 版本号相同，更新本地包后也需强制重装。

Node RPC：先按下一节使用 Python CLI 打开会话并保持运行，再在另一个终端执行：

```bash
npm install
node example/rpc/node.js --serial "$SERIAL"
```

`package.json` 将 Node SDK 固定到 `sdk/aidebug-0.10.0.tgz`，包含相同版本的 Node CLI。
当前 SDK 包与 [SHA256SUMS](sdk/SHA256SUMS) 一起保留在子模块中，
无需从历史 Release 下载同版本号的旧包。

两个客户端应输出 `add(7, 5) = 12` 和 `RPC round-trip complete`。

## 命令行连接

Python CLI 从启动阶段加载 RPC 脚本，加载后自动放行：

```bash
.venv/bin/aidebug run -d "$SERIAL" -p dev.aidebug.examples.demo \
  --spawn -l example/rpc/agent.js
```

可将 `--spawn` 换成 `--attach` 观察已有进程，或用 `--reuse` 连接已有端点；
`-v` 显示 SDK 诊断日志。Node CLI 使用已经就绪的端点：

```bash
./node_modules/.bin/aidebug run -d "$SERIAL" -p dev.aidebug.examples.demo \
  --reuse -l example/rpc/agent.js
```

在 `aidebug>` 输入 `script.exports.add(7, 5)`，应返回 `12`。
两套 CLI 分别通过 `.venv/bin/aidebug --help` 与
`./node_modules/.bin/aidebug --help` 查看其实际参数。

## 编辑器代码提示

仓库附带 aidebug 的类型声明，直接用 TRAE / VS Code 打开本仓库目录：

- [types/aidebug.d.ts](types/aidebug.d.ts)：运行时的 `NativeFunction`、`NativePointer`、
  `Memory`、`Module`、`Interceptor`、`Java`、`TextShadow`、`Root` 和 Companion API。
- [types/runtime.d.ts](types/runtime.d.ts)：补充 `rpc.exports` 声明。
- [types/index.d.ts](types/index.d.ts)：当前 Node SDK 的 `Session`、`Script` 等类型，
  与本目录 SDK 包中的声明一致；Node 的会话模式仍为 `reuse`。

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
示例与多数插件使用 `console.log` 输出普通日志；Open & Activity Hook 使用
`__android_log_print` 写入 `testaidebug` 日志标签。RPC 客户端按 `log` 事件接收。
[plugin/jsconfig.json](plugin/jsconfig.json) 单独为 WebUI 提供 DOM 类型。

## 从源码构建

```bash
npm run check
python3 tools/build_demo.py
python3 tools/package_modules.py
```

输出在 `dist/`：两个示例 ZIP、五个插件 ZIP、两个当前 SDK 安装包和演示 APK。
模块打包命令同时校验并同步 `sdk/` 的安装包，更新 `dist/SHA256SUMS`。
先构建演示 APK，再打包模块，使摘要包含本次 APK。
HMA 构建需要 JDK、Android SDK platform 34+ 和 build-tools 35+，
脚本会把 [Java 过滤器](plugin/hide-my-app-list/java/QueryFilter.java) 编译为 DEX 并内嵌到模块。
演示 App 另需 NDK，要求见 [构建说明](demo-app/README.md)。
当前 SDK 安装包保留在 `sdk/`，`npm run check` 同时核对其摘要、CLI 入口与类型声明。
发布时可将同一批 SDK 包作为 Release 附件，并附带 `SHA256SUMS`。
