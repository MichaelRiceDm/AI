using LifeDashboard.Host.Plugins;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;

namespace LifeDashboard.Host.Api.Controllers;

[ApiController]
public sealed class HealthController(IConfiguration config, PluginRegistry registry, HostPaths paths) : ControllerBase
{
    [HttpGet("/health")]
    public async Task<ActionResult<object>> Get()
    {
        var db = "ok";
        try
        {
            await using var conn = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = paths.DbPath }.ToString());
            await conn.OpenAsync();
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = "SELECT 1";
            await cmd.ExecuteScalarAsync();
        }
        catch
        {
            db = "error";
        }

        return Ok(new
        {
            version = config["Version"],
            uptime = Environment.TickCount64 / 1000,
            plugins = registry.Entries.Count,
            db
        });
    }
}
