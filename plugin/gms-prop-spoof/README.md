# GMS Prop Spoof

当前版本为 **0.4.0**，源码与配置同步自 aidebug 的 `src/plugins/gms-prop-spoof/`。
[module.js](module.js) 在所选进程中应用 [pif.prop](pif.prop)：
GMS 主进程和 unstable 按配置更新 Build 字段与 property 私有映射，Vending 使用对应的兼容分支。
系统全局 `getprop` 保持原值；身份字段的修改不会补齐新版 framework API。

进程分支直接使用运行时的 `Process.name`，保留完整进程名；spawn 使用启动通道捕获的身份。
模块不再自行读取 `/proc/self/cmdline`，也不依赖不同的 `__MODULE_ID__` 区分进程。
运行时无法提供名称时明确报错。

## 运行与配置

1. 按[仓库教程](../../README.md)准备 aidebug 并启动服务。
2. 管理 App 已内置同 ID 模块，也可导入本地构建的 `gms-prop-spoof.zip` 更新。
   选择 GMS 主进程、unstable 或 `com.android.vending` 作用域，使用 `attach` 模式并保存。
   GMS unstable 的实际进程名为 `com.google.android.gms.unstable`；
   管理器中也可能显示为 `com.google.android.gms:unstable`。主进程为 `com.google.android.gms`。
3. 从模块“配置”按钮打开 [WebUI](webroot/index.html)，导入或粘贴 `pif.prop`
   文本并保存，再手动开启模块。运行配置写入模块目录的 `config.json`。
4. 查看模块日志与实际字段值。进程内字段一致性与平台实际返回的结果需分别核对。

[config.json](config.json) 和模块清单的初始配置都使用 `pifProp` 字符串保存完整文本。
当前配置开启 `spoofBuild`、`spoofProps`、`spoofVendingBuild` 和 `spoofVendingSdk`，
关闭 `spoofProvider`、`spoofSignature` 和 `DEBUG`；本模块未实现
`spoofProvider` 和 `spoofSignature` 对应的适配能力。
`SDK_INT` 为可选整数，不能高于实际运行环境 SDK；当前配置未设置该字段。

[native/atomics.S](native/atomics.S) 保留脚本内嵌的 24 字节 AArch64 原语源码，
包含 relaxed load/store 和 release fence。原语已内嵌在 JS 中，设备无需额外安装 `.so`。
算法参考 [PlayIntegrityFix 的 inject_s 分支](https://github.com/KOWX712/PlayIntegrityFix/tree/fe32d5ba4df3eb57f88b9af43aa0036f7888c33d)。

## 构建

从仓库根目录执行：

```bash
python3 tools/package_modules.py
```

输出 `dist/gms-prop-spoof.zip`，包含模块清单、JS、`disable`、初始 `config.json`、
`pif.prop` 与 WebUI。AArch64 原语源码和本教程保留在仓库。
统一打包命令也会构建 HMA，因此需要 JDK 与 Android SDK；环境要求见仓库教程。
