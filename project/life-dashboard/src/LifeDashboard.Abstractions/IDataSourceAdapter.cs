namespace LifeDashboard.Abstractions;

// 预留：二期客户端实现；服务器不做数据代理（总纲 D4/D18）
public interface IDataSourceAdapter
{
    string Name { get; }
    Task<DataSourceResponse> FetchAsync(DataSourceRequest request);
}
