# Hide My App List（HMA）

当前版本为 **1.7.2**，JS、Java 过滤器、模块清单、SELinux 规则与 WebUI
同步自 aidebug 的 `src/plugins/hide-my-app-list/`；命中日志沿用示例仓库的
`console.log` 输出接口。

[module.js](module.js) 在 `system_server` 中挂接 AppsFilter 的
`shouldFilterApplication`，并在 PackageManager 返回安装列表时按调用方规则过滤。
开启单应用 `aggressiveFilter` 后，也过滤 Intent 解析结果。

[java/QueryFilter.java](java/QueryFilter.java) 是模块私有的批量过滤器。
构建脚本按源码 SHA-256 的前 12 位生成类名，使用 D8 生成 DEX，并把类名与
base64 DEX 内嵌到设备模块；运行时通过 `InMemoryDexClassLoader` 加载。
`verbose: true` 时使用 JS 路径输出命中日志，默认最多 40 条。
Java 过滤器在需要时获取 PackageManager；服务尚未发布时保留系统查询结果，
按 500 ms 间隔重新尝试，临时不可用状态不写入 UID 缓存。

## 运行与配置

1. 按[仓库教程](../../README.md)准备 aidebug，启动服务。
2. 管理 App 已内置 HMA。选择 `system_server` 作用域和 `attach` 模式，
   先打开模块“配置”，通过 [WebUI](webroot/index.html) 添加调用方与待过滤包名，
   再手动开启。修改源码后可导入 `hide-my-app-list.zip` 更新同 ID 插件。
3. 在调用方 App 中重新查询包列表，对照规则与实际返回结果。模块加载前已缓存的
   应用列表不会被自动清除，需要重新触发查询。

WebUI 的“设置”页还提供管理器的系统数据隔离开关。该设置通过管理器接口单独保存，
与下面的 HMA 规则配置分开；修改后按界面提示检查实际状态。

配置示例：

```json
{
  "rules": {
    "com.example.caller": {
      "hide": ["com.example.target"],
      "all": false,
      "aggressiveFilter": false
    }
  },
  "exempt": [],
  "verbose": false
}
```

规则键是调用方包名，值可以是包名数组或上面的对象。`"*"` 调用方匹配所有第三方
App；`hide: "*"` 或 `all: true` 过滤第三方包，保留自身、系统包与 `exempt`。
精确指定的 `hide` 包名优先于 `exempt`；`exempt` 只影响过滤全部的规则。
没有规则时模块只输出提示并返回，不安装过滤 Hook。

预期日志包含已加载规则数、已挂接的 `shouldFilterApplication` 重载数与
PackageManager 安装列表入口。支持类与方法取决于 Android/ROM 版本，
未找到或安装失败会报告具体错误；不能仅凭启用开关判断过滤已生效。

[sepolicy.rule](sepolicy.rule) 提供 `system_server` 的 Agent、Java 跳板和
相关代码映射执行权限，与 ZIP 一起导入。关闭模块后重新查询并核对恢复的可见性；
不同 ROM 的挂接与卸载行为需要分别验证。

## 构建

```bash
python3 tools/build_hma.py --sdk "$ANDROID_SDK_ROOT" --output dist/hide-my-app-list.zip
```

从仓库根目录执行，需要 JDK、Android SDK platform 34+ 和 build-tools 35+。
输出包含 `module.json`、带 DEX 的 `module.js`、`disable`、`sepolicy.rule`
与完整 `webroot/`，Java 源码保留在仓库。直接压缩未编译的源码目录不会包含批量过滤器。
