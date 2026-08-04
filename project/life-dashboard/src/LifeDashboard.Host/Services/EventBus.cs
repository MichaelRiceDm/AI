using System.Collections.Concurrent;
using LifeDashboard.Abstractions;

namespace LifeDashboard.Host.Services;

public sealed class EventBus : IEventBus
{
    private readonly ConcurrentDictionary<Type, List<Delegate>> _subscribers = new();

    public void Publish<T>(T message) where T : class
    {
        if (!_subscribers.TryGetValue(typeof(T), out var handlers))
            return;

        foreach (var handler in handlers.ToArray())
        {
            try
            {
                ((Action<T>)handler)(message);
            }
            catch
            {
                // 单个订阅者异常不影响其他订阅者
            }
        }
    }

    public IDisposable Subscribe<T>(Action<T> handler) where T : class
    {
        var subscriptions = _subscribers.GetOrAdd(typeof(T), _ => new List<Delegate>());
        lock (subscriptions)
            subscriptions.Add(handler);

        return new Subscription(() =>
        {
            lock (subscriptions)
                subscriptions.Remove(handler);
        });
    }

    private sealed class Subscription(Action unsubscribe) : IDisposable
    {
        private bool _disposed;

        public void Dispose()
        {
            if (_disposed)
                return;
            _disposed = true;
            unsubscribe();
        }
    }
}
