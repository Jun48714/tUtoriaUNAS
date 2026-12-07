namespace TutoriaUNAS.Api.Services;

public interface IMonitoreoService
{
    Task<object> Escuela(CancellationToken ct);
}
