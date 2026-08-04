namespace LifeDashboard.Abstractions;

public interface IUpdateService
{
    Task<VersionInfo?> CheckAsync();
    Task<Stream?> DownloadAsync(string version);
}

public sealed class VersionInfo
{
    public string Latest { get; set; } = "";
    public string Url { get; set; } = "";
    public string Notes { get; set; } = "";
    public bool Force { get; set; }
}
