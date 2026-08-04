using LifeDashboard.Abstractions;
using Microsoft.AspNetCore.Mvc;

namespace LifeDashboard.Host.Api.Controllers;

[ApiController]
public sealed class UpdateController(IUpdateService updateService) : ControllerBase
{
    [HttpGet("/api/update/check")]
    public async Task<ActionResult<object>> Check()
    {
        var info = await updateService.CheckAsync();
        return info is null
            ? NotFound(new { code = "not_found", message = "版本清单不存在" })
            : Ok(info);
    }

    [HttpGet("/api/update/download")]
    public ActionResult<object> Download([FromQuery] string v)
        => NotFound(new { code = "not_found", message = "一期未提供更新包，下载接口为占位" });
}
