namespace LifeDashboard.Abstractions;

public sealed class DataSourceRequest
{
    public string Source { get; set; } = "";
    public Dictionary<string, string> Parameters { get; set; } = new();
}

public sealed class DataSourceResponse
{
    public string Source { get; set; } = "";
    public object? Data { get; set; }
    public bool FromCache { get; set; }
    public bool IsFallback { get; set; }
}
