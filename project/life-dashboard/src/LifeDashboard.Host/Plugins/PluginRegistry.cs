using LifeDashboard.Abstractions;

namespace LifeDashboard.Host.Plugins;

public sealed class PluginEntry
{
    public required PluginManifest Manifest { get; init; }
    public required IPlugin Plugin { get; init; }
    public required IPluginContext Context { get; init; }
    public bool Enabled { get; set; }
    public string? Error { get; set; }
}

public sealed class PluginRegistry
{
    private readonly Dictionary<string, PluginEntry> _entries = new();

    public IReadOnlyDictionary<string, PluginEntry> Entries => _entries;

    public void Register(PluginEntry entry) => _entries[entry.Manifest.Id] = entry;

    public bool TryGet(string id, out PluginEntry? entry) => _entries.TryGetValue(id, out entry);
}
