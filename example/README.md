# 使用示例

三个示例共用根目录的 [demo-app](../demo-app/README.md)，环境准备、
SDK 安装和命令见[仓库教程](../README.md)。

| 目录 | 内容 |
| --- | --- |
| [open-activity](open-activity/README.md) | 一个模块同时 Hook Native `open` 和 Java `Activity.onCreate` |
| [root-companion](root-companion/README.md) | 创建 root 伴生进程，执行 `ls /data/local/tmp`，打印结果并显式关闭 |
| [rpc](rpc/README.md) | 一份目标进程脚本，配套 Python 和 Node RPC 客户端 |

所有命令都从本仓库根目录运行。目标进程脚本引用 `../../types/runtime.d.ts`，
直接打开也有 aidebug API 提示；普通日志使用 `console.log`。
