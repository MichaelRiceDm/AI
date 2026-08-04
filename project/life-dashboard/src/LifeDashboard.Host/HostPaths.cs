namespace LifeDashboard.Host;

public sealed record HostPaths(
    string DataDirectory,
    string DbPath,
    string SecretsPath,
    string PluginsPath,
    string ReleasesPath,
    string VersionFilePath);
