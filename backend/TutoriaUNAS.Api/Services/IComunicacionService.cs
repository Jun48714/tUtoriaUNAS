using TutoriaUNAS.Api.DTOs;

namespace TutoriaUNAS.Api.Services;

public interface IComunicacionService
{
    Task Eliminar(string id, int version, CancellationToken ct);
    Task<string> Guardar(string? id, MensajeInput r, CancellationToken ct);
}
