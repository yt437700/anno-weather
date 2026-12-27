# 插件工作区

本目录用于放置 DevKit 加载的外部插件。

## 目录约定

```text
plugins/
└── <插件ID>/
    └── main.js      ← 编译后的 CommonJS 入口
```

## 示例插件

`hello-anno/` 是随套件提供的已编译示例。启动程序后，它会在公告页右下角显示 `Hello Anno` 徽标；不需要时可删除该目录。

源码与工程配置在 `../sdk/examples/hello-anno/`。
