# LifeDashboard · 数据中心（一期）

生活仪表盘的**个人数据中心 / 同步枢纽**（设计依据：[总纲](../../docs/life-dashboard/生活仪表盘-底座内核设计.md)、[实现设计](../../docs/life-dashboard/底座实现设计.md)）。

一期只做服务端：数据层 + 插件引擎 + API + skey 鉴权 + 更新分发。客户端（MAUI）、同步联调、数据源直连均属二期。

## 环境要求

- .NET 10 SDK（`dotnet --version` 验证）

## 快速开始

```powershell
# 1. 编译（首次会还原 NuGet 依赖）
dotnet build LifeDashboard.slnx

# 2. 运行（监听 http://0.0.0.0:5130）
dotnet run --project src\LifeDashboard.Host

# 3. 内置自检（KV 读写 / 软删除 / 数据域隔离 / 事件总线 / 插件引擎）
dotnet run --project src\LifeDashboard.Host -- --self-test
```

启动日志会打印 skey（默认 `dev-skey-2026`，正式使用前请重置）。所有接口除 `/health` 外都需请求头 `X-Skey`。

## 目录结构

```
LifeDashboard.slnx
├── src/
│   ├── LifeDashboard.Abstractions/   契约层（插件与服务器共享）
│   └── LifeDashboard.Host/           数据中心服务
├── plugins/HelloPlugin/              插件引擎验证示例
├── releases/version.json             版本清单
└── data/                             运行时数据（SQLite + secrets，git 忽略）
```

> 路径说明：开发期运行时目录锚定在解决方案根目录（`data/`、`plugins/`、`releases/`）；正式部署时若无 sln 标记则锚定当前工作目录，也可通过 `appsettings.json` 修改。

## API 一览

| 接口 | 方法 | 鉴权 | 说明 |
|---|---|---|---|
| `/health` | GET | 否 | 健康检查（版本/运行时长/插件数/数据库） |
| `/api/auth/verify` | GET | 是 | 校验 skey |
| `/api/plugins` | GET | 是 | 插件列表 |
| `/api/plugins/{id}/enable`、`/disable` | POST | 是 | 启用 / 禁用插件 |
| `/api/settings` | GET / PUT | 是 | 系统设置（appName 等） |
| `/api/update/check` | GET | 是 | 版本检查 |
| `/api/update/download` | GET | 是 | 下载更新包（一期占位 404） |

详细请求/响应见实现设计文档 §6。

## 配置（appsettings.json）

- `Urls`：监听地址与端口（默认 `http://0.0.0.0:5130`）
- `Skey`：首次启动时使用的 skey（会加密持久化到 `data/secrets.json`，此后以持久化值为准）
- `Data/Plugins/Update`：各运行时目录路径

## 插件开发

见 [plugins/README.md](plugins/README.md)。
