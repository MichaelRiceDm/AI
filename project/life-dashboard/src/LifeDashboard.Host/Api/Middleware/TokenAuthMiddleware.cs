using System.Security.Cryptography;
using System.Text;
using LifeDashboard.Host.Data;

namespace LifeDashboard.Host.Api.Middleware;

public sealed class TokenAuthMiddleware(RequestDelegate next, SecretStore secretStore)
{
    private const string HeaderName = "X-Skey";
    private static readonly PathString HealthPath = "/health";

    public async Task InvokeAsync(HttpContext context)
    {
        if (context.Request.Path.StartsWithSegments(HealthPath))
        {
            await next(context);
            return;
        }

        if (!context.Request.Headers.TryGetValue(HeaderName, out var header)
            || !FixedTimeEquals(header.ToString(), secretStore.Skey))
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            context.Response.ContentType = "application/json";
            await context.Response.WriteAsJsonAsync(new { code = "unauthorized", message = "skey 缺失或无效" });
            return;
        }

        await next(context);
    }

    private static bool FixedTimeEquals(string a, string b)
        => CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(a), Encoding.UTF8.GetBytes(b));
}
