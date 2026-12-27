# 插件工作区（workspace）

DevKit 从此目录加载外部插件。每个插件使用独立子目录，入口文件必须命名为 `main.js`：

```text
workspace/plugins/<插件ID>/main.js
```

- 目录名应与入口对象中的 `id` 一致，格式为 `^[a-z0-9][a-z0-9._-]{0,63}$`。
- 程序加载 CommonJS `main.js`，不会执行 TypeScript 源码。
- 插件 ID 不能与内置插件或其他已加载插件重复。
- 修改插件后需重启程序；当前不支持热更新。

## 安装插件

将已编译的插件入口复制到工作区。程序重启后会扫描该目录并尝试加载插件。

```bash
mkdir -p workspace/plugins/my-plugin
cp /path/to/my-plugin/dist/main.js workspace/plugins/my-plugin/main.js
../scripts/start-dev.sh
```

Windows 使用 `..\scripts\start-dev.bat` 启动。

`plugins/hello-anno/` 是已编译的示例插件。不需要时可以删除该目录。
源码与工程配置在 `../sdk/examples/hello-anno/`。

## 日志

`../data/logs/app.log`（JSONL），插件相关事件：

| event | 含义 |
|---|---|
| `plugin.init` | 插件初始化成功 |
| `plugin.init-failed` | 初始化失败（含超时；只影响该插件） |
| `plugin.log` | 插件通过 `anno.logger` 写的日志 |
| `plugin.destroy` | 卸载时 `destroy()` 执行完成 |
| `plugin.load-failed` | 入口非法 / 模块加载失败 / ID 重复 |
| `external-plugins-disabled` | 当前构建不允许外部插件（DevKit 不会出现） |
