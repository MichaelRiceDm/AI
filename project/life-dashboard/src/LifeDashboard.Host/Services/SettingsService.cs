using LifeDashboard.Abstractions;
using LifeDashboard.Host.Data;
using LifeDashboard.Host.Data.Models;
using Microsoft.EntityFrameworkCore;

namespace LifeDashboard.Host.Services;

public sealed class SettingsService(IDbContextFactory<AppDbContext> dbFactory) : ISettingsService
{
    public async Task<string?> GetAsync(string key)
    {
        await using var db = await dbFactory.CreateDbContextAsync();
        var setting = await db.SystemSettings.FindAsync(key);
        return setting?.Value;
    }

    public async Task SetAsync(string key, string value)
    {
        await using var db = await dbFactory.CreateDbContextAsync();
        var setting = await db.SystemSettings.FindAsync(key);
        if (setting is null)
        {
            db.SystemSettings.Add(new SystemSetting { Key = key, Value = value });
        }
        else
        {
            setting.Value = value;
        }
        await db.SaveChangesAsync();
    }
}
