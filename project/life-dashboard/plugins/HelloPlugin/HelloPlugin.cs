using LifeDashboard.Abstractions;
using Microsoft.Extensions.Logging;

namespace HelloPlugin;

public sealed class HelloPlugin : IPlugin
{
    private IPluginContext? _context;
    private bool _started;

    public string Id => "hello";

    public Task InitializeAsync(IPluginContext context)
    {
        _context = context;
        context.Logger.LogInformation("[hello] 初始化完成");
        return Task.CompletedTask;
    }

    public async Task StartAsync()
    {
        if (_context is null || _started)
            return;

        _started = true;
        _context.Logger.LogInformation("[hello] 插件启动，写入示例记录");
        await _context.Data.SetAsync("hello-record", new HelloRecord
        {
            Message = "Hello from plugin",
            At = DateTimeOffset.UtcNow
        });
    }

    public Task StopAsync()
    {
        _started = false;
        _context?.Logger.LogInformation("[hello] 插件停止");
        return Task.CompletedTask;
    }

    public sealed class HelloRecord
    {
        public string? Message { get; set; }
        public DateTimeOffset At { get; set; }
    }
}
