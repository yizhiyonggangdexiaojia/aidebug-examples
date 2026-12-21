# Open & Activity Hook

当前版本为 **1.0.0**。[module.js](module.js) 先执行 `TextShadow.enable(true)`，
再记录 `libc.so!open` 的路径、flags 和返回值，以及
`Activity.onCreate(Bundle)` 的 Activity 类名。Java Hook 使用常规的
`.implementation` 替换实现，通过 `this` 访问 Activity，显示 Toast 后使用
`onCreate.call(this, bundle)` 调用原方法。

## 运行

1. 按[仓库教程](../../README.md)准备 aidebug，启用内核框架并加载 `xiaojia-hide`。
2. 管理 App 已内置同 ID 模块，也可导入本地构建的 `open-activity-hook.zip` 更新。
3. 选择需要观察的 App 作用域并保存。`spawn` 可从启动开始观察；
   `attach` 安装后需要等待下一次对应调用。清单中的应用仅为推荐项。
4. 手动开启模块并查看日志：

```bash
adb -s "$SERIAL" logcat -s testaidebug:I
```

加载成功会输出 `Hooks installed: libc.so!open, Activity.onCreate(Bundle), textShadow=on`。
后续日志包含 `open("路径", flags) = 返回值` 和 `Activity.onCreate: 类名`。
TextShadow 或 Hook 安装失败时直接报告加载错误。

## 构建

从仓库根目录执行：

```bash
python3 tools/package_modules.py
```

输出 `dist/open-activity-hook.zip`，包含模块清单、JS 与 `disable`，新导入默认关闭。
统一打包命令也会构建 HMA，因此需要 JDK 与 Android SDK；环境要求见仓库教程。
此插件沿用内置模块 ID；[open + Activity 使用示例](../../example/open-activity/README.md)
使用独立的演示模块 ID 和演示 App。
