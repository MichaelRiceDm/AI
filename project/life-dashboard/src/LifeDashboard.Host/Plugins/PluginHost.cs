using LifeDashboard.Abstractions;
using LifeDashboard.Host.Data;

namespace LifeDashboard.Host.Plugins;

public sealed class PluginHost(
    PluginLoader loader,
    PluginRegistry registry,
    IDataStoreFactory storeFactory,
    IEventBus eventBus,
    ILogger<PluginHost> logger)
{
    public async Task StartAsync()
    {
        foreach (var (manifest, _, plugin) in loader.LoadAll())
        {
            try
            {
                var context = new PluginContext(manifest, storeFactory.Create(manifest.DataScope), eventBus, logger);
                await plugin.InitializeAsync(context);
                await plugin.StartAsync();
                registry.Register(new PluginEntry
                {
                    Manifest = manifest,
                    Plugin = plugin,
                    Context = context,
                    Enabled = true
                });
                logger.LogInformation("插件已加载: {Id} v{Version}（数据域 {Scope}）", manifest.Id, manifest.Version, manifest.DataScope);
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "插件加载失败: {Id}", manifest.Id);
            }
        }
    }

    public async Task<bool> SetEnabledAsync(string id, bool enabled)
    {
        if (!registry.TryGet(id, out var entry) || entry is null)
            return false;

        if (enabled && !entry.Enabled)
        {
            await entry.Plugin.StartAsync();
            entry.Enabled = true;
            logger.LogInformation("插件已启用: {Id}", id);
        }
        else if (!enabled && entry.Enabled)
        {
            await entry.Plugin.StopAsync();
            entry.Enabled = false;
            logger.LogInformation("插件已禁用: {Id}", id);
        }

        return true;
    }

    public async Task StopAsync()
    {
        foreach (var entry in registry.Entries.Values)
        {
            try
            {
                await entry.Plugin.StopAsync();
            }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "插件停止失败: {Id}", entry.Manifest.Id);
            }
        }
    }
}
