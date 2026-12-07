namespace TutoriaUNAS.Api.Services;

/// <summary>
/// Esqueleto de los procesos que se repiten mientras la API está viva: abre un ámbito por ciclo, repite de inmediato
/// mientras quede trabajo, tolera solo los fallos que cada proceso declara recuperables y se detiene sin ruido al cerrar la API.
/// </summary>
public abstract class TrabajoPeriodico(IServiceScopeFactory scopes) : BackgroundService
{
    protected abstract TimeSpan Intervalo { get; }
    protected virtual TimeSpan EsperaInicial => TimeSpan.Zero;
    protected virtual bool Habilitado => true;

    /// <returns>Verdadero si queda trabajo pendiente y conviene repetir sin esperar el intervalo.</returns>
    protected abstract Task<bool> Ciclo(IServiceProvider services, CancellationToken ct);

    protected virtual bool EsRecuperable(Exception ex) => true;
    protected abstract void AlFallar(Exception ex);

    protected sealed override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!Habilitado) return;
        try
        {
            if (EsperaInicial > TimeSpan.Zero) await Task.Delay(EsperaInicial, stoppingToken);
            while (!stoppingToken.IsCancellationRequested)
            {
                if (await EjecutarCiclo(stoppingToken)) continue;
                await Task.Delay(Intervalo, stoppingToken);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Cierre normal de la API.
        }
    }

    private async Task<bool> EjecutarCiclo(CancellationToken ct)
    {
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            return await Ciclo(scope.ServiceProvider, ct);
        }
        catch (Exception ex) when (EsRecuperable(ex) && !(ex is OperationCanceledException && ct.IsCancellationRequested))
        {
            AlFallar(ex);
            return false;
        }
    }
}
