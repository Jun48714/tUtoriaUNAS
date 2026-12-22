using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using TutoriaUNAS.Api.Configuration;
using TutoriaUNAS.Api.DTOs;
using TutoriaUNAS.Api.Services;

namespace TutoriaUNAS.Api.Controllers;

/// <summary>
/// Constancias de Cumplimiento de Actividades de Tutoría: elegibilidad tras F02 aprobado,
/// emisión oficial con correlativo único, anulación trazable, configuración y verificación pública por QR.
/// </summary>
[ApiController, Route("api/constancias"), Authorize(Policy = RoleNames.TutoringAccessPolicy), RequestSizeLimit(128_000)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class ConstanciasController(IConstanciasService constancias) : ControllerBase
{
    [HttpGet]
    public Task<PanelConstanciasDto> Panel([FromQuery] string? semestreId, CancellationToken ct) =>
        constancias.Panel(semestreId, ct);

    [HttpGet("{id}")]
    public Task<ConstanciaDto> Obtener(string id, CancellationToken ct) =>
        constancias.Obtener(id, ct);

    [HttpPut("plantilla")]
    public Task<PlantillaConstanciaDto> GuardarPlantilla(GuardarPlantillaConstanciaDto input, CancellationToken ct) =>
        constancias.GuardarPlantilla(input, ct);

    [HttpPost]
    public Task<ConstanciaDto> Emitir(EmitirConstanciaDto input, CancellationToken ct) =>
        constancias.Emitir(input, ct);

    [HttpPost("{id}/anular")]
    public Task<ConstanciaDto> Anular(string id, AnularConstanciaDto input, CancellationToken ct) =>
        constancias.Anular(id, input, ct);

    [HttpGet("verificar/{codigo}"), AllowAnonymous, EnableRateLimiting("account-check")]
    public Task<VerificacionConstanciaDto> Verificar(string codigo, CancellationToken ct) =>
        constancias.VerificarPublica(codigo, ct);
}
