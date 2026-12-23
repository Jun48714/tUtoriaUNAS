using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using TutoriaUNAS.Api.Configuration;
using TutoriaUNAS.Api.DTOs;
using TutoriaUNAS.Api.Services;

namespace TutoriaUNAS.Api.Controllers;

/// <summary>Conexión con la API de Bienestar Universitario y consulta del historial. Se consulta por POST para que el DNI no quede en la URL.</summary>
[ApiController, Route("api/bienestar"), Authorize(Policy = RoleNames.TutoringAccessPolicy, Roles = RoleNames.Coordination), RequestSizeLimit(256_000)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class BienestarController(IBienestarService bienestar) : ControllerBase
{
    [HttpGet("conexion"), RequierePermiso("integraciones", "ver")]
    public Task<ConexionBienestarDto> Conexion(CancellationToken ct) => bienestar.Conexion(ct);

    [HttpPut("conexion"), RequierePermiso("integraciones", "editar")]
    public Task<ConexionBienestarDto> Guardar(ConexionBienestarInput input, CancellationToken ct) => bienestar.Guardar(input, ct);

    [HttpPost("probar"), RequierePermiso("integraciones", "editar")]
    public Task<PruebaBienestarDto> Probar(PruebaBienestarInput input, CancellationToken ct) => bienestar.Probar(input, ct);

    [HttpPost("consultar"), RequierePermiso("integraciones", "ver")]
    public Task<HistorialBienestarDto> Consultar(ConsultaBienestarInput input, CancellationToken ct) => bienestar.Consultar(input, ct);
}
