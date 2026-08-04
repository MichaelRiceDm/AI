using System.Reflection;
using System.Runtime.Loader;

namespace LifeDashboard.Host.Plugins;

public sealed class PluginLoadContext(string assemblyPath)
    : AssemblyLoadContext($"Plugin:{Path.GetFileName(assemblyPath)}", isCollectible: true)
{
    private readonly AssemblyDependencyResolver _resolver = new(assemblyPath);

    protected override Assembly? Load(AssemblyName assemblyName)
    {
        // 共享依赖（LifeDashboard.Abstractions 等）优先复用默认上下文已加载的程序集，
        // 避免插件 ALC 重复加载同一程序集导致类型身份不一致。
        var shared = AssemblyLoadContext.Default.Assemblies
            .FirstOrDefault(a => a.GetName().Name == assemblyName.Name);
        if (shared is not null)
            return shared;

        var assemblyPath = _resolver.ResolveAssemblyToPath(assemblyName);
        return assemblyPath is not null ? LoadFromAssemblyPath(assemblyPath) : null;
    }

    protected override IntPtr LoadUnmanagedDll(string unmanagedDllName)
    {
        var path = _resolver.ResolveUnmanagedDllToPath(unmanagedDllName);
        return path is not null ? LoadUnmanagedDllFromPath(path) : IntPtr.Zero;
    }
}
