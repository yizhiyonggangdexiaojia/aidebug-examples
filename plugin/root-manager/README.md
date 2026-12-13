# Root Manager

[module.js](module.js) 在所选 App 的 `Activity.onCreate` 返回后创建独立 root
companion，调用 [root.js](root.js) 的 `mountSu(pid)`。root 端进入这个 App
既有的私有挂载命名空间，在 `/system/bin` 建立只读 overlay，使
`/system/bin/su` 的内容与设备 `/data/adb/su` 一致。

它保持 App UID 不变；App 后续执行 `su` 是否获得 root，仍由设备 root 管理器授权。
模块不启用 `TextShadow`。

## 运行

1. 按[仓库教程](../../README.md)安装并启动 aidebug。
2. 确认设备提供可执行的 `/data/adb/su`，目标 App 使用独立的挂载命名空间。
   root 端会检查普通 App UID 和命名空间持有进程数；不满足条件时直接报错。
3. 管理 App 已内置 Root Manager。选择目标 App 的 `spawn` 作用域并手动开启；
   若修改了源码，先导入构建得到的 `root-manager.zip` 更新同 ID 模块。
4. 完全停止并重新打开目标 App，等 Activity 创建，再从 App 内执行自己的 `su` 调用。

预期日志：

```text
[root-manager] Activity.onCreate: /system/bin/su mounted; App UID unchanged
```

失败时日志包含具体操作和 `errno`。`root.js` 持有命名空间 FD，检查已有挂载内容；
失败时撤销本次创建的 overlay/tmpfs，恢复 companion 自身的命名空间并关闭 FD。
App 端在 `finally` 中显式关闭 companion。

成功挂载保留在目标 App 的命名空间中，关闭伴生进程不会立即移除它。
用完后关闭模块，完全停止并重开 App，使新进程使用未安装本模块的挂载视图。

## 从源码构建

```bash
python3 tools/package_modules.py
```

命令从仓库根目录运行，输出 `dist/root-manager.zip`。
[mount/.keep](mount/.keep) 确保设备安装时创建 `mount/`，这个目录是 tmpfs 的挂载点。
不要只打包两个 JS 而遗漏目录。
