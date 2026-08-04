using LifeDashboard.Abstractions;
using LifeDashboard.Host.Data;
using LifeDashboard.Host.Plugins;

namespace LifeDashboard.Host;

public static class SelfTest
{
    public static async Task RunAsync(IServiceProvider services)
    {
        var failures = new List<string>();
        var factory = services.GetRequiredService<IDataStoreFactory>();
        var registry = services.GetRequiredService<PluginRegistry>();

        // 0. 插件引擎：Hello 插件已加载并写入数据
        if (registry.Entries.Count != 1)
            failures.Add($"插件注册数异常: 期望 1，实际 {registry.Entries.Count}");

        var helloStore = factory.Create("hello:*");
        var helloRecord = await helloStore.GetAsync<HelloProbe>("hello-record");
        if (helloRecord is null || helloRecord.Message != "Hello from plugin")
            failures.Add("Hello 插件数据未写入（插件加载链路异常）");

        // 1. KV 写入 / 读取
        var storeA = factory.Create("alpha:*");
        await storeA.SetAsync("rec-1", new Note { Text = "hello" });
        var read = await storeA.GetAsync<Note>("rec-1");
        if (read is null || read.Text != "hello")
            failures.Add("KV 写入/读取失败");

        // 2. 软删除
        await storeA.DeleteAsync("rec-1");
        var afterDelete = await storeA.GetAsync<Note>("rec-1");
        if (afterDelete is not null)
            failures.Add("软删除后仍能读到记录");

        // 3. 数据域隔离
        var storeB = factory.Create("beta:*");
        var cross = await storeB.QueryAsync<Note>();
        if (cross.Count != 0)
            failures.Add("跨数据域读到数据（隔离失效）");

        // 4. 非法 scope 拒绝
        try
        {
            factory.Create("bad-scope");
            failures.Add("非法 scope 未被拒绝");
        }
        catch (ArgumentException)
        {
            // 预期行为
        }

        // 5. 事件总线
        var bus = services.GetRequiredService<IEventBus>();
        var fired = 0;
        using var sub = bus.Subscribe<Note>(_ => fired++);
        bus.Publish(new Note { Text = "x" });
        if (fired != 1)
            failures.Add("事件总线发布/订阅失败");

        Console.WriteLine(failures.Count == 0
            ? "SELF-TEST PASS"
            : "SELF-TEST FAIL:\n" + string.Join("\n", failures));
        Environment.ExitCode = failures.Count == 0 ? 0 : 1;
    }

    private sealed class Note
    {
        public string? Text { get; set; }
    }

    private sealed class HelloProbe
    {
        public string? Message { get; set; }
        public DateTimeOffset At { get; set; }
    }
}
