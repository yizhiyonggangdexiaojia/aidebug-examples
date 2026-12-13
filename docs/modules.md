# 持久模块与 Root Companion

CLI 会话适合试脚本。持久模块适合已经确定的逻辑：在手机导入 ZIP、选择目标进程、
手动开启后，由服务按作用域运行，不需要电脑持续连接。

## 打包与启用

```bash
python3 tools/package_modules.py
```

生成：

```text
dist/aidebug-demo-observer.zip
dist/aidebug-demo-companion.zip
```

也可以从 GitHub Releases 下载这两个 ZIP。每个包根目录直接包含 `module.json`
和 `module.js`；companion 示例另有 `root.js`。两个包都带 `disable`，因此导入后
默认关闭。

在管理 App 的模块页导入一个 ZIP，打开“作用域”，选择推荐的
`dev.aidebug.examples.demo`，选择 spawn 模式，保存，再手动开启模块并重新打开
演示 App。Java 观察模块直接挂接系统 Activity 的生命周期方法。

`demo-observer` 只观察 `Activity.onCreate`，不修改返回值。`demo-companion` 在模块运行时
连接一次 root companion，输出身份并立即关闭；不会后台常驻，也不修改目标 App UID。
它的 `info()` 导出返回本次启动时的观测结果，便于随后核对已退出的 companion PID。

## 配置

`module.json` 的 `apps` 是作用域推荐项，推荐不等于已选择或已开启。
`config` 是默认配置，实际脚本可以读取 `__MODULE_CONFIG__`。
停用时服务会撤销模块脚本；重启目标 App 的必要性取决于模块是否修改了无法由卸载
恢复的状态。本仓库两个模块只安装观察 Hook 或读取独立 companion 的身份。

## Root Companion

`root.js` 在本次连接创建的独立 root 进程内执行。App 中的 `module.js` 使用：

```javascript
const companion = connectCompanion();
try {
    const identity = companion.execJS('rootIdentity()');
    send(identity);
} finally {
    companion.close();
}
```

`execJS()` 提交的是 JavaScript 源码字符串；`rootIdentity()` 来自模块的
`root.js`。那里同样可以使用 `NativeFunction`、`Module` 和 `Memory`，
`Root.uid` / `Root.pid` 描述的是 companion 自身，不是目标 App 的身份。

每次连接独立创建 root 进程。完成后显式 `close()`，不要仅关闭 App 或把
“任务完成”“FD 已关闭”“进程已退出”视为同一件事。
