using System.Collections.Concurrent;
using Microsoft.Extensions.DependencyInjection;
using TutoriaUNAS.Api.Services;

namespace TutoriaUNAS.Api.Tests;

// El esqueleto de los procesos en segundo plano se prueba una sola vez, con intervalos de milisegundos.
public sealed class TrabajoPeriodicoTests
{
    private sealed class TrabajoDePrueba(Func<int, Task<bool>> ciclo, TimeSpan intervalo, Func<Exception, bool>? recuperable = null, bool habilitado = true)
        : TrabajoPeriodico(new ServiceCollection().BuildServiceProvider().GetRequiredService<IServiceScopeFactory>())
    {
        private int ciclos;
        public int Ciclos => Volatile.Read(ref ciclos);
        public ConcurrentBag<Exception> Fallos { get; } = [];

        protected override TimeSpan Intervalo => intervalo;
        protected override bool Habilitado => habilitado;
        protected override async Task<bool> Ciclo(IServiceProvider services, CancellationToken ct) => await ciclo(Interlocked.Increment(ref ciclos));
        protected override bool EsRecuperable(Exception ex) => recuperable?.Invoke(ex) ?? base.EsRecuperable(ex);
        protected override void AlFallar(Exception ex) => Fallos.Add(ex);
    }

    private static readonly TimeSpan Corto = TimeSpan.FromMilliseconds(5);

    private static async Task Esperar(Func<bool> condicion)
    {
        var limite = DateTime.UtcNow.AddSeconds(5);
        while (!condicion())
        {
            Assert.True(DateTime.UtcNow < limite, "La condición no se cumplió a tiempo.");
            await Task.Delay(5);
        }
    }

    [Fact]
    public async Task RepiteElCicloYSeDetieneSinErrorAlCancelar()
    {
        var trabajo = new TrabajoDePrueba(_ => Task.FromResult(false), Corto);
        await trabajo.StartAsync(CancellationToken.None);
        await Esperar(() => trabajo.Ciclos >= 3);

        await trabajo.StopAsync(CancellationToken.None);

        await trabajo.ExecuteTask!;
        Assert.Empty(trabajo.Fallos);
    }

    [Fact]
    public async Task ContinuaTrasUnFalloRecuperableYLoAvisa()
    {
        var trabajo = new TrabajoDePrueba(n => n == 1 ? throw new InvalidOperationException("fallo ficticio") : Task.FromResult(false), Corto);
        await trabajo.StartAsync(CancellationToken.None);
        await Esperar(() => trabajo.Ciclos >= 3);
        await trabajo.StopAsync(CancellationToken.None);

        var fallo = Assert.Single(trabajo.Fallos);
        Assert.IsType<InvalidOperationException>(fallo);
    }

    [Fact]
    public async Task UnFalloNoRecuperableDetieneElTrabajoSinSilenciarlo()
    {
        var trabajo = new TrabajoDePrueba(_ => throw new InvalidOperationException("fallo ficticio"), Corto, recuperable: _ => false);

        await Assert.ThrowsAsync<InvalidOperationException>(async () =>
        {
            await trabajo.StartAsync(CancellationToken.None);
            await trabajo.ExecuteTask!;
        });
        Assert.Empty(trabajo.Fallos);
    }

    [Fact]
    public async Task RepiteDeInmediatoMientrasHayaTrabajoYLuegoEspeLaDuracionDelIntervalo()
    {
        var trabajo = new TrabajoDePrueba(n => Task.FromResult(n < 3), TimeSpan.FromHours(1));
        await trabajo.StartAsync(CancellationToken.None);
        await Esperar(() => trabajo.Ciclos == 3);

        await Task.Delay(150);
        await trabajo.StopAsync(CancellationToken.None);

        Assert.Equal(3, trabajo.Ciclos);
    }

    [Fact]
    public async Task NoEjecutaNadaSiNoEstaHabilitado()
    {
        var trabajo = new TrabajoDePrueba(_ => Task.FromResult(false), Corto, habilitado: false);
        await trabajo.StartAsync(CancellationToken.None);

        await trabajo.ExecuteTask!;
        await trabajo.StopAsync(CancellationToken.None);

        Assert.Equal(0, trabajo.Ciclos);
    }
}
