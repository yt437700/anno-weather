# 数据目录（data）

DevKit 程序使用此目录保存配置、日志、插件数据和运行时缓存。

启动脚本会在启动前更新套件目录配置，使程序继续使用本套件中的 `data/` 和插件工作区。

| 路径 | 内容 |
|---|---|
| `app-config.json` | 程序配置（`anno.config` 读写） |
| `logs/app.log` | 统一应用日志（JSONL）；插件日志事件 `plugin.log` / `plugin.init` |
| `plugin-data/<插件ID>.json` | `anno.storage` 的按插件隔离存储 |
| 其它子目录 | Chromium 缓存 / Cookie 等运行时数据（自动生成） |

删除整个 `data/` 目录会清除程序配置和所有插件存储。下次启动时程序会重新创建该目录。
