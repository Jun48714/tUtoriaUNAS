using TutoriaUNAS.Api.DTOs;

namespace TutoriaUNAS.Api.Services;

public interface IBienestarService
{
    Task<ConexionBienestarDto> Conexion(CancellationToken ct);
    Task<ConexionBienestarDto> Guardar(ConexionBienestarInput input, CancellationToken ct);
    Task<PruebaBienestarDto> Probar(PruebaBienestarInput input, CancellationToken ct);
    Task<HistorialBienestarDto> Consultar(ConsultaBienestarInput input, CancellationToken ct);
}
