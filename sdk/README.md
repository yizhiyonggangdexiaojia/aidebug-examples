# 当前 SDK 与 CLI

这里保留从 aidebug 当前源码在干净临时目录构建的 **0.10.0** 宿主安装包：

- [Python SDK](aidebug-0.10.0-py3-none-any.whl)：包含 Python CLI，支持
  `spawn`、`attach`、`reuse`、`resume()`、多进程与 MCP。
- [Node SDK](aidebug-0.10.0.tgz)：包含 Node CLI，当前支持已有调试端点的 `reuse`。
- [SHA256SUMS](SHA256SUMS)：核对两个包的实际字节；同版本号的历史包内容可能不同。

安装包沿用 aidebug 的收费授权规则，不适用示例仓库的 MIT 许可证。
包中不包含管理 APK、设备 Native 运行组件、激活码或资源解密密钥。
管理 App 负责安装、授权并启动设备组件；SDK 调用设备上已经安装的组件。

## 安装

从示例仓库根目录执行：

```bash
python3 -m venv .venv
.venv/bin/python -m pip install --force-reinstall sdk/aidebug-0.10.0-py3-none-any.whl
npm install
.venv/bin/aidebug version
./node_modules/.bin/aidebug version
```

Python 即使版本号相同也需强制重装。`package.json` 将 Node SDK 固定到本目录的包；
替换同名包后，用 `npm install --force` 更新本地安装。
两套 CLI 的帮助分别由 `.venv/bin/aidebug --help` 和
`./node_modules/.bin/aidebug --help` 查看。具体运行命令见[仓库教程](../README.md)。

## 更新

发行方从 aidebug 主项目运行 `python3 tools/build-sdk`，把本次 wheel 和 tgz
同步到本目录，更新 `SHA256SUMS`，并将同批 Node 包中的两份类型声明同步到
`types/`。`npm run check` 会核对包摘要、CLI 入口和类型声明一致性。
`python3 tools/package_modules.py` 会把同一批 SDK 包同步到 `dist/`，
并更新该目录中 ZIP、APK、wheel 和 tgz 的 `SHA256SUMS`。
版本号变化时同时更新 `package.json`、CI 与教程中的包路径。
