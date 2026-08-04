using LifeDashboard.Abstractions;
using LifeDashboard.Host.Api.Dto;
using Microsoft.AspNetCore.Mvc;

namespace LifeDashboard.Host.Api.Controllers;

[ApiController]
public sealed class SettingsController(ISettingsService settings) : ControllerBase
{
    [HttpGet("/api/settings")]
    public async Task<ActionResult<object>> Get()
    {
        var appName = await settings.GetAsync("appName") ?? "我的房间";
        return Ok(new { appName });
    }

    [HttpPut("/api/settings")]
    public async Task<ActionResult<object>> Put([FromBody] SettingsPutRequest request)
    {
        if (string.IsNullOrWhiteSpace(request.AppName))
            return BadRequest(new { code = "bad_request", message = "appName 不能为空" });

        await settings.SetAsync("appName", request.AppName.Trim());
        return Ok(new { ok = true });
    }
}
