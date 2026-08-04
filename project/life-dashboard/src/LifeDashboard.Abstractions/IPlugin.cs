namespace LifeDashboard.Abstractions;

public interface IPlugin
{
    string Id { get; }
    Task InitializeAsync(IPluginContext context);
    Task StartAsync();
    Task StopAsync();
}
