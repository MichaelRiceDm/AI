using Microsoft.Extensions.Logging;

namespace LifeDashboard.Abstractions;

public interface IPluginContext
{
    IDataStore Data { get; }
    IEventBus Events { get; }
    ILogger Logger { get; }
}
