namespace LifeDashboard.Abstractions;

public sealed class PluginManifest
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Version { get; set; } = "1.0.0";
    public string Summary { get; set; } = "";
    public string Entry { get; set; } = "";
    public string DataScope { get; set; } = "";
    public Dictionary<string, string[]> Platforms { get; set; } = new();
}
