# Root Companion

[module.js](module.js) 在演示 App 进程中执行，
[root.js](root.js) 在本次连接创建的独立 root 进程中执行。示例只做三步：

1. `connectCompanion()` 创建 root 进程并完成 `root.js` 初始化。
2. `execJS('listTmp()')` 在 root 端执行 `Root.exec('ls /data/local/tmp')`，
   用 `console.log` 打印目录内容并同步返回文本。
3. App 端打印返回文本，在 `finally` 中调用 `companion.close()`，等待进程退出和 FD 关闭。

## 运行

按[根目录说明](../../README.md)准备环境，关闭上一个 Hook 模块，然后导入
`aidebug-root-companion.zip`，选择演示 App `dev.aidebug.examples.demo`
作用域和 `spawn` 模式，手动开启。完全停止演示 App 后重新打开，模块会在启动时
同步完成上面的工作，再放行 App。

模块在手机上独立工作，无需电脑常驻。root 端 `console.log` 写入服务日志，
可以在管理 App 的服务日志页面查看，也可在电脑读取：

```bash
adb -s "$SERIAL" shell "su -c 'tail -n 100 /data/adb/aidebug/service.log'"
```

此模块需要通过管理 App 的模块作用域链路加载。把 `module.js` 当作普通
CLI 脚本加载不会建立相同的 Companion 环境。

## 命令行同步并以 spawn 启动

安装[根目录说明](../../README.md)中的 Node SDK，关闭上一个 Hook 模块，
保留设备上的 aidebug 服务运行。从本仓库根目录执行：

```bash
./node_modules/.bin/aidebug module install example/root-companion
./node_modules/.bin/aidebug module bind dev.aidebug.examples.demo \
  aidebug-root-companion --mode spawn
./node_modules/.bin/aidebug module enable aidebug-root-companion
./node_modules/.bin/aidebug module sync -d "$SERIAL"
adb -s "$SERIAL" shell am force-stop dev.aidebug.examples.demo
adb -s "$SERIAL" shell am start -n dev.aidebug.examples.demo/.MainActivity
```

`install` 安装本地模块目录，`bind --mode spawn` 配置启动作用域，`enable`
显式开启模块，`sync` 将模块（包括 `root.js`）和作用域同步到设备。
随后 `am start` 触发 App 启动，设备服务在 spawn 阶段执行 `module.js`；
`connectCompanion()` 创建 root 进程，等同步工作和显式关闭完成后再放行 App。

这里使用 `./node_modules/.bin/aidebug`，因为 Python CLI 目前不提供
`module` 子命令。普通 `run --spawn -l example/root-companion/module.js` 和
宿主 `module run` 均不负责建立此模块的 Companion 上下文。

## 核对结果

日志应显示设备 `/data/local/tmp` 的实际目录内容。目录为空时输出为空；
命令退出码非零时抛出包含退出码和命令输出的错误，App 端仍会在 `finally` 中关闭连接。

再次完全停止并启动演示 App，会创建新的 root 进程并重新列目录。
示例用完就显式关闭，不留下常驻 root 进程。
