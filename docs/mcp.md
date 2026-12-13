# MCP

aidebug 的 Python CLI 可以作为 stdio MCP server，让支持 MCP 的客户端通过工具
打开会话、加载脚本和读取结果。手机仍需先激活、安装运行组件并启动服务。

以下是一个客户端配置示例。把 `command` 替换成安装 SDK 后的 aidebug 可执行文件
完整路径，把 `SERIAL` 替换成实际 ADB 设备序列号：

```json
{
  "mcpServers": {
    "aidebug": {
      "command": "/absolute/path/to/.venv/bin/aidebug",
      "args": ["mcp", "-d", "SERIAL"]
    }
  }
}
```

让客户端先读取服务提供的工具定义，再打开 `dev.aidebug.examples.demo` 的会话。
加载脚本时提供本仓库 `scripts/` 中的实际源码或客户端工具要求的文件参数。
结束时关闭自己创建的会话。

这个 stdio 进程用于协议通信，直接在终端启动后等待输入是正常现象；它不是
`aidebug run` 的交互控制台。
