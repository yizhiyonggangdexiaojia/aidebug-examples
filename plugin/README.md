# aidebug 插件

这里保留五个插件的完整源码与设备运行资源。环境准备和 SDK 安装见
[仓库教程](../README.md)；这些源码采用本仓库的 MIT 许可证，运行依赖已授权的 aidebug。

| 插件 | 运行位置 | 资源 |
| --- | --- | --- |
| [Root Manager](root-manager/README.md) | 所选 App（spawn）+ 独立 root companion | `module.js`、`root.js`、`mount/.keep` |
| [Hide My App List（HMA）](hide-my-app-list/README.md) | `system_server`（attach） | JS、Java 过滤器、SELinux 规则、WebUI |
| [SSL Writer](ssl-writer/README.md) | 所选 App（spawn 或 attach） | JS、WebUI |
| [GMS Prop Spoof](gms-prop-spoof/README.md) | GMS unstable / Vending（attach） | JS、`config.json`、`pif.prop`、WebUI、AArch64 原语源码 |
| [Open & Activity Hook](open-activity-hook/README.md) | 所选 App（spawn 或 attach） | JS、模块清单 |

Root Manager、HMA、GMS Prop Spoof 与 Open & Activity Hook 已内置于管理 App，
无需导入即可使用；首次安装默认关闭，
更新时管理器保留原有配置、作用域和开关。本仓库也提供同 ID 的插件 ZIP，
用于阅读、修改后构建与导入更新。

## 构建

从本仓库根目录执行：

```bash
export ANDROID_SDK_ROOT="/实际的/Android/sdk"
npm install
npm run check
python3 tools/package_modules.py
```

输出 `dist/root-manager.zip`、`dist/hide-my-app-list.zip`、`dist/ssl-writer.zip`、
`dist/gms-prop-spoof.zip` 和 `dist/open-activity-hook.zip`，
同时打包两个使用示例。HMA 需要 JDK、platform 34+ 和 build-tools 35+，
构建时生成 DEX 并内嵌到 `module.js`，不需要手动复制编译产物。
也可单独构建 HMA：

```bash
python3 tools/build_hma.py --sdk "$ANDROID_SDK_ROOT" --output dist/hide-my-app-list.zip
```

ZIP 都带 `disable`，新导入时默认关闭。清单中的 `apps` 推荐项沿用原模块，
实际作用域仍需手动选择并保存。
导入后按各插件教程选择作用域、配置并手动开启。HMA、SSL Writer 与 GMS Prop Spoof 的 WebUI
从管理 App 的模块“配置”按钮进入，使用管理器提供的 `Aidebug` 桥接。
设备 ZIP 只包含运行所需的文件；教程、编辑器配置和 Java 源码保留在仓库。
