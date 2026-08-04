using LifeDashboard.Abstractions;
using LifeDashboard.Host.Data;
using LifeDashboard.Host.Plugins;
using LifeDashboard.Host.Services;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace LifeDashboard.Host.Extensions;

public static class ServiceCollectionExtensions
{
    public static IServiceCollection AddLifeDashboard(this IServiceCollection services, IConfiguration config)
    {
        // 开发期锚定解决方案根目录（data/plugins/releases 与设计文档一致）；
        // 正式部署时无 sln 标记，回退到当前工作目录。
        var root = ResolveRoot();
        var dataDir = Path.GetFullPath(Path.Combine(root, config["Data:Path"] ?? "data"));
        var pluginsPath = Path.GetFullPath(Path.Combine(root, config["Plugins:Path"] ?? "plugins"));
        var releasesPath = Path.GetFullPath(Path.Combine(root, config["Update:ReleasesPath"] ?? "releases"));

        var paths = new HostPaths(
            DataDirectory: dataDir,
            DbPath: Path.Combine(dataDir, config["Data:DbFile"] ?? "room.db"),
            SecretsPath: Path.Combine(dataDir, config["Data:SecretsFile"] ?? "secrets.json"),
            PluginsPath: pluginsPath,
            ReleasesPath: releasesPath,
            VersionFilePath: Path.Combine(releasesPath, config["Update:VersionFile"] ?? "version.json"));

        Directory.CreateDirectory(dataDir);
        Directory.CreateDirectory(releasesPath);

        var connectionString = new SqliteConnectionStringBuilder { DataSource = paths.DbPath }.ToString();
        EnsureSchema(connectionString);

        services.AddSingleton(paths);
        services.AddSingleton(connectionString);
        services.AddSingleton(sp => new SecretStore(paths.SecretsPath, config["Skey"]));
        services.AddDbContextFactory<AppDbContext>(o => o.UseSqlite(connectionString));

        services.AddSingleton<IEventBus, EventBus>();
        services.AddSingleton<IDataStoreFactory>(new DataStoreFactory(connectionString));
        services.AddSingleton<ISettingsService, SettingsService>();
        services.AddSingleton<IUpdateService>(new UpdateService(paths));
        services.AddSingleton<PluginRegistry>();
        services.AddSingleton<PluginHost>();
        services.AddSingleton(sp => new PluginLoader(
            paths.PluginsPath,
            sp.GetRequiredService<ILogger<PluginLoader>>()));

        services.AddControllers();
        return services;
    }

    private static string ResolveRoot()
    {
        var dir = new DirectoryInfo(Directory.GetCurrentDirectory());
        while (dir is not null)
        {
            if (File.Exists(Path.Combine(dir.FullName, "LifeDashboard.slnx"))
                || File.Exists(Path.Combine(dir.FullName, "LifeDashboard.sln")))
            {
                return dir.FullName;
            }
            dir = dir.Parent;
        }
        return Directory.GetCurrentDirectory();
    }

    private static void EnsureSchema(string connectionString)
    {
        using var conn = new SqliteConnection(connectionString);
        conn.Open();
        using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS SystemSettings (
                Key TEXT NOT NULL PRIMARY KEY,
                Value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS PluginData (
                Scope TEXT NOT NULL,
                Key TEXT NOT NULL,
                Json TEXT NOT NULL,
                UpdatedAt INTEGER NOT NULL,
                Deleted INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (Scope, Key)
            );
            CREATE INDEX IF NOT EXISTS IX_PluginData_Scope_UpdatedAt
                ON PluginData (Scope, UpdatedAt);
            """;
        cmd.ExecuteNonQuery();
    }
}
