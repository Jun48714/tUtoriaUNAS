using Microsoft.EntityFrameworkCore.Storage;
using TutoriaUNAS.Api.Entities;

namespace TutoriaUNAS.Api.Services;

public interface ITutoriaContext
{
    DateTimeOffset Ahora { get; }
    string Hoy { get; }
    Task<IDbContextTransaction> Transaccion(ActorTutoria actor, CancellationToken ct, string? clave = null);
    Task<ActorTutoria> Actor(CancellationToken ct);
    Task<PeriodoEntity> Periodo(ActorTutoria actor, CancellationToken ct);
    Task ExigirPeriodoAbierto(ActorTutoria actor, CancellationToken ct);
    Task<AsignacionEntity> Asignacion(ActorTutoria actor, string estudianteId, string semestre, CancellationToken ct);
    void Auditar(ActorTutoria actor, string accion, string recurso, int version);
}
