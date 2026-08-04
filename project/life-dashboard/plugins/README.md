# 插件开发规范（一期定稿）

依据总纲 §六 与实现设计 §7。一期插件引擎已实现并用 Hello 插件验证；业务插件（记账/健身等）留待专门的插件设计阶段。

## 目录与构建

一个插件 = 一个文件夹，包含：

```
plugins/<id>/
├── manifest.json           插件清单
├── <id>.csproj             类库项目（TargetFramework net10.0）
└── <Entry> 对应的源码       实现 IPlugin 的类
```

构建产物（dll / pdb / deps.json / runtimeconfig.json）必须落在插件目录内，底座启动时按 manifest 加载。

**项目设置要点**（参考 `HelloPlugin/HelloPlugin.csproj`）：

```xml
<PropertyGroup>
  <TargetFramework>net10.0</TargetFramework>
  <OutputPath>..\..\plugins\<id>\</OutputPath>
  <AppendTargetFrameworkToOutputPath>false</AppendTargetFrameworkToOutputPath>
  <EnableDynamicLoading>true</EnableDynamicLoading>
</PropertyGroup>
```

构建插件：`dotnet build plugins/<id>`。

## manifest.json

```json
{
  "id": "hello",
  "name": "Hello",
  "version": "1.0.0",
  "summary": "插件引擎验证示例",
  "entry": "HelloPlugin.dll",
  "dataScope": "hello:*",
  "platforms": {}
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | 是 | 全局唯一，小写字母/数字/连字符 |
| `name` | 是 | 展示名称 |
| `version` | 是 | 语义化版本 |
| `summary` | 否 | 一句话简介 |
| `entry` | 是 | 入口程序集文件名（相对插件目录） |
| `dataScope` | 是 | 数据域，格式 `插件id:*` |
| `platforms` | 否 | 平台能力声明（D11），一期留空 |

## 插件生命周期（IPlugin）

```csharp
public interface IPlugin
{
    string Id { get; }
    Task InitializeAsync(IPluginContext context);   // 底座启动时调用一次
    Task StartAsync();                              // 初始化后 / 禁用后再启用时调用
    Task StopAsync();                               // 禁用时 / 底座关闭时调用
}
```

## 插件上下文（IPluginContext）

- `Data`（IDataStore）：插件专属数据访问，**只能读写自己 `dataScope` 内的数据**，越域由底座强制拒绝。
- `Events`（IEventBus）：发布 / 订阅事件，插件间松耦合通信。
- `Logger`（ILogger）：日志。

## 数据存储（KV/JSON）

```csharp
public interface IDataStore
{
    Task<T?> GetAsync<T>(string key);
    Task SetAsync<T>(string key, T value);
    Task<IReadOnlyList<T>> QueryAsync<T>(Func<T, bool>? filter = null);
    Task DeleteAsync(string key);   // 软删除
}
```

- 底层为 SQLite 单表 `PluginData(Scope, Key, Json, UpdatedAt, Deleted)`。
- `key` 即业务记录 ID（建议 UUID）；`UpdatedAt` / `Deleted` 由底座自动维护，为二期同步（总纲 §9）预留。
- 插件卸载只移除功能，数据保留；卸载后数据可导出。

## 与底座共享契约

插件通过 `ProjectReference` 引用 `LifeDashboard.Abstractions`。底座加载插件时，共享程序集统一复用默认上下文，避免类型身份冲突。
