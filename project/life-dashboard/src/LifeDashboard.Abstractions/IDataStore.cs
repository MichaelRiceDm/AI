namespace LifeDashboard.Abstractions;

public interface IDataStore
{
    Task<T?> GetAsync<T>(string key);
    Task SetAsync<T>(string key, T value);
    Task<IReadOnlyList<T>> QueryAsync<T>(Func<T, bool>? filter = null);
    Task DeleteAsync(string key);
}
