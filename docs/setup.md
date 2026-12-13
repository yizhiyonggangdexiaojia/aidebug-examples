# 安装与连接

## 手机

1. 安装 aidebug 管理 APK，按设备当前支持的 root 方案授予所需权限。
2. 在管理 App 输入有效激活码。
3. 点击“运行组件 → 安装／更新”，再启动服务。
4. 安装演示 App。运行示例时保持手机可连接、解锁，方便观察页面。

SDK 不会替你安装运行组件或自动启动服务。管理 App 的开机自启动开关由用户决定。
激活后，在授权有效期和当前设备绑定仍有效的条件下，可离线安装与使用。
清除管理 App 数据或安装凭据后，原授权可能无法继续使用。

基础示例无需开启 Root Manager、HMA 或 xiaojia-hide。这些功能有自己的作用域和
启用动作；安装工具或启动服务不等于开启它们。

## 电脑

Python 和 Node SDK 安装包均可从
[GitHub Release](https://github.com/yizhiyonggangdexiaojia/aidebug-examples/releases/tag/v0.1.0)
下载。以下命令在示例仓库根目录运行。

Python SDK：

```bash
mkdir -p dist
curl -fL https://github.com/yizhiyonggangdexiaojia/aidebug-examples/releases/download/v0.1.0/aidebug-0.9.0-py3-none-any.whl \
  -o dist/aidebug-0.9.0-py3-none-any.whl
python3 -m venv .venv
.venv/bin/python -m pip install dist/aidebug-0.9.0-py3-none-any.whl
.venv/bin/aidebug --version
adb devices -l
```

Node SDK：

```bash
mkdir -p dist
curl -fL https://github.com/yizhiyonggangdexiaojia/aidebug-examples/releases/download/v0.1.0/aidebug-0.9.0.tgz \
  -o dist/aidebug-0.9.0.tgz
npm install --no-save ./dist/aidebug-0.9.0.tgz
node clients/node-rpc.js --serial "$SERIAL"
```

SDK 包含配套运行组件，安装后仍需手机上的 aidebug 管理 App、有效收费授权与已启动的服务。
示例源码的 MIT 许可证不适用于 SDK 安装包；Native 核心源码和授权密钥不随 Release 发布。

## 常见错误

| 错误或现象 | 核对方式 |
| --- | --- |
| `MANAGER_MISSING` | 手机是否已安装 aidebug 管理 App |
| `ENGINE_MISSING` | 是否已在 App 中安装运行组件 |
| `LICENSE_MISSING` | 当前授权是否有效、是否匹配安装绑定与组件 |
| `SERVICE_NOT_RUNNING` | 在管理 App 启动服务；刷新页面确认实际状态 |
| `PROCESS_NOT_RUNNING` | attach 前先打开演示 App，或改用默认 spawn |
| `export not found` | 确认使用演示 App；04–05 要在 App 页面出现后调用 `install()` |
| `Java` 类找不到 | 确认包名是 `dev.aidebug.examples.demo`，演示 App 安装正确 |
| 没有新的 Hook 消息 | 演示 App 保持前台，点“执行一次”；attach 不会重放过去的调用 |
| `INSTALL_FAILED_UPDATE_INCOMPATIBLE` | 演示 APK 的开发签名不同，卸载旧演示 App 后再装 |
| 连续会话 attach 返回 `InternalError` | 重新启动演示 App 再 attach，或使用默认 spawn；每个示例默认使用新进程 |

不要把 Native 函数地址从另一台手机或上一次运行复制过来。ASLR 会改变地址，
示例在当前进程通过模块名和导出名实时查找。
