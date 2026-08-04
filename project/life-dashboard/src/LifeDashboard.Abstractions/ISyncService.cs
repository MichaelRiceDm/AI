namespace LifeDashboard.Abstractions;

// 预留：二期实现；接口本期定稿（总纲 §9）
public interface ISyncService
{
    Task<IReadOnlyList<SyncEntry>> PullAsync(long since);
    Task PushAsync(IReadOnlyList<SyncEntry> changes);
}

public sealed class SyncEntry
{
    public string Scope { get; set; } = "";
    public string Key { get; set; } = "";
    public string? Json { get; set; }
    public long UpdatedAt { get; set; }
    public bool Deleted { get; set; }
}
