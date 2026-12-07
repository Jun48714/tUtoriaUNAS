using System.Text.Json;
using TutoriaUNAS.Api.DTOs;

namespace TutoriaUNAS.Api.Services;

public interface ICalendarioService
{
    Task<JsonElement[]> Listar(CancellationToken ct);
    Task<JsonElement> Guardar(string? id, CalendarioInput r, CancellationToken ct);
    Task Eliminar(string id, int version, CancellationToken ct);
}
