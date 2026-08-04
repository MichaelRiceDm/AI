using System.Text.Json;
using LifeDashboard.Abstractions;

namespace LifeDashboard.Host.Plugins;

public sealed class PluginLoader(string pluginsRoot, ILogger<PluginLoader> logger)
{
    private static readonly JsonSerializerOptions ManifestJsonOptions = new()
    {
        PropertyNameCaseInsensitive = true
    };

    public IEnumerable<(PluginManifest Manifest, PluginLoadContext Context, IPlugin Plugin)> LoadAll()
    {
        if (!Directory.Exists(pluginsRoot))
        {
            logger.LogWarning("插件目录不存在: {Path}", pluginsRoot);
            yield break;
        }

        foreach (var dir in Directory.GetDirectories(pluginsRoot))
        {
            logger.LogInformation("扫描插件目录: {Dir}", dir);
            var manifestPath = Path.Combine(dir, "manifest.json");
            if (!File.Exists(manifestPath))
            {
                logger.LogWarning("缺少 manifest.json，跳过: {Dir}", dir);
                continue;
            }

            PluginManifest? manifest;
            try
            {
                manifest = JsonSerializer.Deserialize<PluginManifest>(File.ReadAllText(manifestPath), ManifestJsonOptions);
            }
            catch (JsonException)
            {
                logger.LogWarning("manifest.json 解析失败，跳过: {Dir}", dir);
                continue;
            }

            if (manifest is null || string.IsNullOrWhiteSpace(manifest.Entry))
            {
                logger.LogWarning("manifest 无效（无 entry），跳过: {Dir}", dir);
                continue;
            }

            var assemblyPath = Path.Combine(dir, manifest.Entry);
            if (!File.Exists(assemblyPath))
            {
                logger.LogWarning("入口程序集不存在: {Assembly}", assemblyPath);
                continue;
            }

            var context = new PluginLoadContext(assemblyPath);
            var assembly = context.LoadFromAssemblyPath(assemblyPath);
            var pluginType = assembly.GetTypes()
                .FirstOrDefault(t => typeof(IPlugin).IsAssignableFrom(t) && !t.IsAbstract && !t.IsInterface);

            if (pluginType is null)
            {
                logger.LogWarning("未找到 IPlugin 实现: {Assembly}", assemblyPath);
                context.Unload();
                continue;
            }

            var plugin = (IPlugin)Activator.CreateInstance(pluginType)!;
            logger.LogInformation("已发现插件类型: {Type}（{Id}）", pluginType.FullName, plugin.Id);
            yield return (manifest, context, plugin);
        }
    }
}
