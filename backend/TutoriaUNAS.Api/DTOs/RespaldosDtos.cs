using System.Text.Json;

namespace TutoriaUNAS.Api.DTOs;

public sealed record EstadoRespaldosDto(
    bool Disponible,
    JsonElement? Catalogo,
    JsonElement? TareaActual,
    string? Mensaje = null);

public sealed record SolicitarRestauracionInput(
    string SnapshotId,
    string Password,
    string Confirmacion);

public sealed record TareaRespaldoAceptadaDto(
    string RequestId,
    string Accion,
    string? SnapshotId,
    int? TiempoEstimadoSegundos);
