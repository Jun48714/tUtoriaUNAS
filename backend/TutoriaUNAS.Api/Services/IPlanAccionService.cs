using TutoriaUNAS.Api.DTOs;

namespace TutoriaUNAS.Api.Services;

public interface IPlanAccionService
{
    Task<PlanAccionDto> Plan(int? anio, CancellationToken ct);
    Task<PlanAccionDto> GuardarTextos(int? anio, GuardarTextosPatDto input, CancellationToken ct);
    Task<PlanAccionDto> GuardarMeses(int? anio, GuardarMesesPatDto input, CancellationToken ct);
    Task<AportePatDto> MiAporte(int? anio, CancellationToken ct);
    Task<AportePatDto> GuardarAporte(int? anio, GuardarAportePatDto input, CancellationToken ct);
    Task<AvisoPatDto[]> Avisos(CancellationToken ct);
    Task<ArchivoDto> Word(int? anio, CancellationToken ct);
}
