using TutoriaUNAS.Api.DTOs;
using TutoriaUNAS.Api.Entities;

namespace TutoriaUNAS.Api.Services;

public interface IDocumentosService
{
    Task<InstrumentoDto> Crear(CrearInstrumentoDto request, CancellationToken ct);
    Task<InstrumentoDto> Leer(string id, CancellationToken ct);
    Task<InstrumentoDto> Propuesta(string id, CancellationToken ct);
    Task<InformeConsolidacionDto> Consolidacion(string id, CancellationToken ct);
    Task<InstrumentoDto> Guardar(string id, GuardarInstrumentoDto request, CancellationToken ct);
    Task Eliminar(string id, int version, CancellationToken ct);
    Task<InstrumentoDto> Revisar(string id, RevisarInstrumentoDto request, CancellationToken ct);

    // Lo usa el estado del portal para decidir qué formularios ve cada actor y completar sus respuestas.
    Task PrepararLecturaMasiva(ActorTutoria actor, IEnumerable<SesionEntity> sesiones, CancellationToken ct, IEnumerable<AsignacionEntity>? asignacionesActivas = null);
    Task<bool> PuedeLeer(ActorTutoria actor, InstrumentoEntity d, CancellationToken ct);
    Task<bool> PuedeLeerResumen(ActorTutoria actor, InstrumentoEntity d, CancellationToken ct);
    Task<Dictionary<string, string>> Canonizar(InstrumentoEntity d, Dictionary<string, string> input, CancellationToken ct);
}
