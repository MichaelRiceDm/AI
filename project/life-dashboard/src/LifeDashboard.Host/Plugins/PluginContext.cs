using LifeDashboard.Abstractions;

namespace LifeDashboard.Host.Plugins;

public sealed class PluginContext(
    PluginManifest manifest,
    IDataStore data,
    IEventBus events,
    ILogger logger) : IPluginContext
{
    public string DataScope { get; } = manifest.DataScope;

    public IDataStore Data { get; } = data;

    public IEventBus Events { get; } = events;

    public ILogger Logger { get; } = logger;
}
