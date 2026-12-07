using TutoriaUNAS.Api.DTOs;

namespace TutoriaUNAS.Api.Services;

public interface IGestionSistemaService
{
    Task SolicitarCambio(SolicitudCambioInput r, CancellationToken ct);
    Task ResolverCambio(string id, ResolverSolicitudInput r, CancellationToken ct);
    Task<string> Actividad(string? id, ActividadInput r, CancellationToken ct);
    Task Seguimiento(string id, SeguimientoInput r, CancellationToken ct);
    Task Inscribir(string id, bool inscribir, CancellationToken ct);
    Task EliminarActividad(string id, int version, CancellationToken ct);
}
