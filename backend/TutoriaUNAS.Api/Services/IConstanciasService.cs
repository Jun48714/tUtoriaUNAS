using TutoriaUNAS.Api.DTOs;

namespace TutoriaUNAS.Api.Services;

public interface IConstanciasService
{
    Task<PanelConstanciasDto> Panel(string? semestreId, CancellationToken ct);
    Task<PlantillaConstanciaDto> GuardarPlantilla(GuardarPlantillaConstanciaDto input, CancellationToken ct);
    Task<ConstanciaDto> Emitir(EmitirConstanciaDto input, CancellationToken ct);
    Task<ConstanciaDto> Anular(string id, AnularConstanciaDto input, CancellationToken ct);
    Task<ConstanciaDto> Obtener(string id, CancellationToken ct);
    Task<VerificacionConstanciaDto> VerificarPublica(string codigo, CancellationToken ct);
}
