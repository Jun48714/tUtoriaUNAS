using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using TutoriaUNAS.Api.Configuration;
using TutoriaUNAS.Api.DTOs;
using TutoriaUNAS.Api.Services;

namespace TutoriaUNAS.Api.Controllers;

/// <summary>Plan de Acción Tutorial: la Comisión lo revisa y exporta; cada tutor registra su parte.</summary>
[ApiController, Route("api/plan-accion"), Authorize(Policy = RoleNames.TutoringAccessPolicy), RequestSizeLimit(128_000)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class PlanAccionController(IPlanAccionService plan) : ControllerBase
{
    [HttpGet]
    public Task<PlanAccionDto> Plan([FromQuery] int? anio, CancellationToken ct) => plan.Plan(anio, ct);

    [HttpPut("textos")]
    public Task<PlanAccionDto> GuardarTextos([FromQuery] int? anio, GuardarTextosPatDto input, CancellationToken ct) => plan.GuardarTextos(anio, input, ct);

    [HttpPut("meses")]
    public Task<PlanAccionDto> GuardarMeses([FromQuery] int? anio, GuardarMesesPatDto input, CancellationToken ct) => plan.GuardarMeses(anio, input, ct);

    [HttpGet("mi-aporte")]
    public Task<AportePatDto> MiAporte([FromQuery] int? anio, CancellationToken ct) => plan.MiAporte(anio, ct);

    [HttpPut("mi-aporte")]
    public Task<AportePatDto> GuardarAporte([FromQuery] int? anio, GuardarAportePatDto input, CancellationToken ct) => plan.GuardarAporte(anio, input, ct);

    [HttpGet("avisos")]
    public Task<AvisoPatDto[]> Avisos(CancellationToken ct) => plan.Avisos(ct);

    [HttpGet("word")]
    public Task<ArchivoDto> Word([FromQuery] int? anio, CancellationToken ct) => plan.Word(anio, ct);
}
