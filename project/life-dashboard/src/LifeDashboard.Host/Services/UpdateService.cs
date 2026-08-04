using System.Text.Json;
using LifeDashboard.Abstractions;

namespace LifeDashboard.Host.Services;

public sealed class UpdateService(HostPaths paths) : IUpdateService
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true
    };

    public async Task<VersionInfo?> CheckAsync()
    {
        if (!File.Exists(paths.VersionFilePath))
            return null;

        await using var stream = File.OpenRead(paths.VersionFilePath);
        return await JsonSerializer.DeserializeAsync<VersionInfo>(stream, JsonOptions);
    }

    public Task<Stream?> DownloadAsync(string version)
    {
        // 一期占位：无更新包
        return Task.FromResult<Stream?>(null);
    }
}
