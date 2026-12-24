# SSL Writer

[module.js](module.js) 从 `SSL_write` / `SSL_read` 及对应 `_ex` 函数的明文边界
关联双向 HTTP/1、HTTP/2 会话，保留请求、响应、头、正文与错误计数。
它观察成功读写的字节，不修改 TLS 调用参数或返回值。

[WebUI](webroot/index.html) 提供历史会话、域名树、搜索、请求响应详情和 HAR 导出。
手机模式使用管理 App 的 `Aidebug` 桥接，读取目标 App 缓存里的记录。

## 运行

1. 按[仓库教程](../../README.md)准备 aidebug，启用内核框架并加载内置
   `xiaojia-hide`，启动服务。
2. 在管理器安装或更新运行组件后，SSL Writer 已内置，选择需要观察的 App 作用域。
   使用尚未内置该模块的旧管理器时，可导入 `ssl-writer.zip`。
   `spawn` 可从启动开始观察；`attach` 只记录模块加载之后的调用。
3. 在模块“配置”页面设置记录容量与域名范围，手动开启模块，重新打开目标 App
   并触发实际请求。演示 App 不联网，需使用有 TLS 请求的目标 App。
4. 再打开模块“配置”页面，在 WebUI 选择历史会话、查看详情或导出 HAR。

默认配置：

```json
{
  "textShadow": true,
  "maxFlows": 500,
  "maxDiskBytes": 16777216,
  "maxHistorySessions": 10,
  "saveOnDevice": true,
  "includeHosts": [],
  "excludeHosts": [],
  "verbose": false
}
```

`textShadow` 默认开启，可在 WebUI“设置”中切换；关闭时 TLS Hook 使用普通模式。
保存后在模块下次加载时生效，`sslWriter.stats().textShadow` 返回本次加载采用的配置。

`includeHosts` 为空时接受全部域名，可填写精确域名或 `*.example.com`；
`excludeHosts` 优先排除。单条正文不再设置采集上限，旧配置中的 `maxBody` 不再生效；
总正文内存仍限制为 16 MiB，持久日志达到 `maxDiskBytes` 后停止追加；
旧历史按 `maxHistorySessions` 清理。页面不展开超过 8 MiB 的正文、解压结果或格式化文本，
已捕获内容仍保留在历史记录和 HAR 导出中。
`saveOnDevice: false` 只保留当前进程的内存记录。

手机记录保存在 App 实际 Android 用户目录的
`cache/.ssl-writer/<captureId>/`，包括 `session.json`、`status.json`、
`flows.jsonl`；写入结束即关闭文件。当前进程中的 `sslWriter.stats()` 可查看
Hook 列表、请求响应计数、`storagePath`、`storageError`、`diskFull`。
`sslWriter.snapshot(after, count)` 分批返回更新的会话，也通过 `rpc.exports` 提供。

模块只在加载时扫描名称含 `ssl`、`boringssl` 或 `cronet` 的已有库，
保留标准读写与 `_ex` 入口及 `SSL_free`，后续加载的库不再扫描。
目标 TLS 入口必须可发现；未导出符号、不同 TLS 实现或 HTTP/3 不保证覆盖。
应对照 Hook 列表、请求计数和实际流量核对结果。关闭模块并重开目标 App 后停止采集，
已保存的历史保留到 App 缓存被清理或历史轮换。

## 构建

```bash
python3 tools/package_modules.py
```

从仓库根目录运行，输出 `dist/ssl-writer.zip`。
ZIP 包含 `module.js`、清单、`disable` 与完整 `webroot/`。
