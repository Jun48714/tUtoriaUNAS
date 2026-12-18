using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using TutoriaUNAS.Api.Configuration;
using TutoriaUNAS.Api.DTOs;
using TutoriaUNAS.Api.Services;

namespace TutoriaUNAS.Api.Controllers;

[ApiController, Route("api/respaldos"), Authorize(Policy = RoleNames.TutoringAccessPolicy, Roles = RoleNames.Coordination), RequestSizeLimit(8192)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class RespaldosController(IRespaldosService respaldos) : ControllerBase
{
    [HttpGet("estado")]
    public Task<EstadoRespaldosDto> Estado(CancellationToken ct) => respaldos.ObtenerEstado(ct);

    [HttpPost("actualizar")]
    public async Task<ActionResult<TareaRespaldoAceptadaDto>> Actualizar(CancellationToken ct)
        => Accepted(await respaldos.SolicitarActualizacion(ct));

    [HttpPost("respaldar")]
    public async Task<ActionResult<TareaRespaldoAceptadaDto>> Respaldar(CancellationToken ct)
        => Accepted(await respaldos.SolicitarRespaldo(ct));

    [HttpPost("restaurar")]
    public async Task<ActionResult<TareaRespaldoAceptadaDto>> Restaurar(SolicitarRestauracionInput input, CancellationToken ct)
        => Accepted(await respaldos.SolicitarRestauracion(input, ct));
}
