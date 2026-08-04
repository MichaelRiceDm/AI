using LifeDashboard.Host;
using LifeDashboard.Host.Api.Middleware;
using LifeDashboard.Host.Data;
using LifeDashboard.Host.Extensions;
using LifeDashboard.Host.Plugins;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddLifeDashboard(builder.Configuration);

var app = builder.Build();

app.UseMiddleware<ErrorMiddleware>();
app.UseMiddleware<TokenAuthMiddleware>();
app.MapControllers();

var pluginHost = app.Services.GetRequiredService<PluginHost>();
var secretStore = app.Services.GetRequiredService<SecretStore>();

app.Logger.LogInformation("数据中心启动，skey: {Skey}（正式使用前请重置）", secretStore.Skey);
await pluginHost.StartAsync();
app.Lifetime.ApplicationStopping.Register(() => pluginHost.StopAsync().GetAwaiter().GetResult());

if (args.Contains("--self-test"))
{
    await SelfTest.RunAsync(app.Services);
    return;
}

await app.RunAsync();
