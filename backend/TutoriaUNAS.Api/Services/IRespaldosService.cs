using TutoriaUNAS.Api.DTOs;

namespace TutoriaUNAS.Api.Services;

public interface IRespaldosService
{
    Task<EstadoRespaldosDto> ObtenerEstado(CancellationToken ct);
    Task<TareaRespaldoAceptadaDto> SolicitarActualizacion(CancellationToken ct);
    Task<TareaRespaldoAceptadaDto> SolicitarRespaldo(CancellationToken ct);
    Task<TareaRespaldoAceptadaDto> SolicitarRestauracion(SolicitarRestauracionInput input, CancellationToken ct);
}
