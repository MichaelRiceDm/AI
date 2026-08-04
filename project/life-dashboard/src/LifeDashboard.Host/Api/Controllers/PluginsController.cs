using LifeDashboard.Host.Plugins;
using Microsoft.AspNetCore.Mvc;

namespace LifeDashboard.Host.Api.Controllers;

[ApiController]
public sealed class PluginsController(PluginRegistry registry, PluginHost host) : ControllerBase
{
    [HttpGet("/api/plugins")]
    public ActionResult<IReadOnlyList<object>> List()
        => Ok(registry.Entries.Values.Select(e => new
        {
            id = e.Manifest.Id,
            name = e.Manifest.Name,
            version = e.Manifest.Version,
            summary = e.Manifest.Summary,
            dataScope = e.Manifest.DataScope,
            enabled = e.Enabled
        }).ToList());

    [HttpPost("/api/plugins/{id}/enable")]
    public Task<ActionResult<object>> Enable(string id) => SetEnabled(id, true);

    [HttpPost("/api/plugins/{id}/disable")]
    public Task<ActionResult<object>> Disable(string id) => SetEnabled(id, false);

    private async Task<ActionResult<object>> SetEnabled(string id, bool enabled)
        => await host.SetEnabledAsync(id, enabled)
            ? Ok(new { ok = true })
            : NotFound(new { code = "not_found", message = "插件不存在" });
}
