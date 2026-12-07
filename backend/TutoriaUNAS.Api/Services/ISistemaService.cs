using TutoriaUNAS.Api.DTOs;
using TutoriaUNAS.Api.Entities;

namespace TutoriaUNAS.Api.Services;

public interface ISistemaService
{
    Task<SistemaDto> Obtener(ActorTutoria actor, PeriodoEntity periodo, CancellationToken ct, string[]? cursosUsados = null, string[]? idsAsignados = null, string[]? escuelasActivasPrecargadas = null);
    Task<PerfilContactoDto> Contacto(ContactoInput r, CancellationToken ct);
    Task Preferencias(PreferenciasInput r, CancellationToken ct);
    Task Lectura(LecturaInput r, CancellationToken ct);
    Task Acceso(string id, AccesoInput r, CancellationToken ct);
    Task Periodo(PeriodoInput r, CancellationToken ct);
    Task Insumo(string id, InsumoInput r, CancellationToken ct);
}
