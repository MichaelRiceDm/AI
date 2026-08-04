using Microsoft.AspNetCore.Mvc;

namespace LifeDashboard.Host.Api.Controllers;

[ApiController]
public sealed class AuthController : ControllerBase
{
    [HttpGet("/api/auth/verify")]
    public ActionResult<object> Verify() => Ok(new { ok = true });
}
