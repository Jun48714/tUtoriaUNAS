using System.Data.Common;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using TutoriaUNAS.Api.Configuration;
using TutoriaUNAS.Api.Data;
using TutoriaUNAS.Api.Domain;
using TutoriaUNAS.Api.DTOs;
using TutoriaUNAS.Api.Entities;
using TutoriaUNAS.Api.Services.Accounts;

namespace TutoriaUNAS.Api.Services;

public interface IRespaldosRepositorio
{
    Task<bool> PasswordValida(ActorTutoria actor, string password, CancellationToken ct);
    Task RegistrarRestauracion(ActorTutoria actor, string snapshotId, CancellationToken ct);
}

public sealed class RespaldosRepositorio(
    TutoriaDbContext db,
    ITutoriaContext context,
    IPasswordHasher<CredencialCuentaEntity> credHasher) : IRespaldosRepositorio
{
    public async Task<bool> PasswordValida(ActorTutoria actor, string password, CancellationToken ct)
    {
        if (actor.Usuario.Issuer == "local-development")
        {
            var hash = actor.Usuario.PasswordHashDesarrollo;
            return !string.IsNullOrEmpty(hash) &&
                new PasswordHasher<UsuarioEntity>().VerifyHashedPassword(actor.Usuario, hash, password) != PasswordVerificationResult.Failed;
        }

        var cred = await db.CredencialesCuenta.AsNoTracking()
            .SingleOrDefaultAsync(c => c.UsuarioId == actor.Usuario.Id, ct);
        return cred is not null && credHasher.VerifyHashedPassword(cred, cred.PasswordHash, password) != PasswordVerificationResult.Failed;
    }

    public async Task RegistrarRestauracion(ActorTutoria actor, string snapshotId, CancellationToken ct)
    {
        context.Auditar(actor, "restaurar-bd", snapshotId, 1);
        await db.SaveChangesAsync(ct);
    }
}

/// <summary>
/// Puente hacia el worker del host (`PANEL_DIR/state/` y `PANEL_DIR/requests/`).
/// Las lecturas de estado no dependen de PostgreSQL para seguir respondiendo durante una restauración en vivo.
/// </summary>
public sealed partial class RespaldosService(
    IOptions<RespaldosOptions> options,
    ITutoriaContext context,
    IRespaldosRepositorio repositorio,
    TimeProvider clock) : IRespaldosService
{
    [GeneratedRegex("^[0-9a-fA-F]{64}$", RegexOptions.CultureInvariant)]
    private static partial Regex SnapshotHex64();

    public async Task<EstadoRespaldosDto> ObtenerEstado(CancellationToken ct)
    {
        var panelDir = options.Value.PanelDir.Trim();
        var disponible = panelDir.Length > 0 && Directory.Exists(Path.Combine(panelDir, "state"));
        var catalogo = disponible ? await LeerJsonOpcional(Path.Combine(panelDir, "state", "catalog.json"), ct) : null;
        var tarea = disponible ? await LeerJsonOpcional(Path.Combine(panelDir, "state", "job.json"), ct) : null;

        // Durante una restauración activa (`status == "running"` y `action == "restore"`), PostgreSQL
        // reinicia el esquema `public`; evitamos bloquear el polling si la consulta de actor falla transitoriamente.
        var restaurandoEnCurso = EsRestauracionActiva(tarea);
        try
        {
            var actor = await context.Actor(ct);
            TutoriaError.Exigir(actor.AdminInstitucional, "Solo la administración institucional puede consultar respaldos.", 403);
        }
        catch (TutoriaError)
        {
            throw;
        }
        catch (Exception ex) when (restaurandoEnCurso && (ex is DbException or InvalidOperationException or TimeoutException))
        {
            // El atributo [Authorize(..., Roles = RoleNames.Coordination)] ya validó el token firmado.
        }

        if (!disponible)
        {
            return new(false, null, null, "El servicio de respaldos externos no está enlazado en este entorno.");
        }

        return new(true, catalogo, tarea, catalogo is null ? "Aún no se ha generado el catálogo inicial de Google Drive." : null);
    }

    public async Task<TareaRespaldoAceptadaDto> SolicitarActualizacion(CancellationToken ct)
    {
        var actor = await ExigirAdmin(ct);
        var panelDir = ExigirPanelDisponible();
        await ExigirSinTareaEnCurso(panelDir, ct);
        var requestId = await EscribirComando(panelDir, "refresh", null, actor.Usuario.Identificador, ct);
        return new(requestId, "refresh", null, 5);
    }

    public async Task<TareaRespaldoAceptadaDto> SolicitarRespaldo(CancellationToken ct)
    {
        var actor = await ExigirAdmin(ct);
        var panelDir = ExigirPanelDisponible();
        await ExigirSinTareaEnCurso(panelDir, ct);
        var requestId = await EscribirComando(panelDir, "backup", null, actor.Usuario.Identificador, ct);
        return new(requestId, "backup", null, 170);
    }

    public async Task<TareaRespaldoAceptadaDto> SolicitarRestauracion(SolicitarRestauracionInput input, CancellationToken ct)
    {
        var actor = await ExigirAdmin(ct);
        TutoriaError.Exigir(
            string.Equals(input.Confirmacion?.Trim(), "RESTAURAR", StringComparison.OrdinalIgnoreCase),
            "Escribe RESTAURAR para confirmar la operación.",
            400);

        var snapshotId = (input.SnapshotId ?? "").Trim();
        TutoriaError.Exigir(
            snapshotId == "latest" || SnapshotHex64().IsMatch(snapshotId),
            "El identificador del respaldo debe ser 'latest' o un ID SHA-256 de 64 caracteres.",
            400);
        TutoriaError.Exigir(!string.IsNullOrEmpty(input.Password), "Ingresa tu contraseña actual para autorizar la restauración.", 400);

        TutoriaError.Exigir(await repositorio.PasswordValida(actor, input.Password, ct), "La contraseña ingresada no es correcta.", 401);

        var panelDir = ExigirPanelDisponible();
        var catalogo = await LeerJsonOpcional(Path.Combine(panelDir, "state", "catalog.json"), ct);
        if (snapshotId != "latest" && catalogo is JsonElement cat && cat.TryGetProperty("snapshots", out var snaps) && snaps.ValueKind == JsonValueKind.Array)
        {
            var existe = snaps.EnumerateArray().Any(s =>
                s.TryGetProperty("id", out var idProp) && string.Equals(idProp.GetString(), snapshotId, StringComparison.OrdinalIgnoreCase));
            TutoriaError.Exigir(existe, "El respaldo seleccionado no figura en el catálogo de Google Drive.", 404);
        }

        await ExigirSinTareaEnCurso(panelDir, ct);

        await repositorio.RegistrarRestauracion(actor, snapshotId, ct);

        var estimado = LeerTiempoEstimado(catalogo);
        var requestId = await EscribirComando(panelDir, "restore", snapshotId.ToLowerInvariant(), actor.Usuario.Identificador, ct);
        return new(requestId, "restore", snapshotId, estimado);
    }

    private async Task<ActorTutoria> ExigirAdmin(CancellationToken ct)
    {
        var actor = await context.Actor(ct);
        TutoriaError.Exigir(actor.AdminInstitucional, "Solo la administración institucional puede gestionar respaldos y restauraciones.", 403);
        return actor;
    }

    private string ExigirPanelDisponible()
    {
        var panelDir = options.Value.PanelDir.Trim();
        TutoriaError.Exigir(
            panelDir.Length > 0 && Directory.Exists(Path.Combine(panelDir, "requests")),
            "El directorio de control de respaldos no está disponible en este entorno.",
            503);
        return panelDir;
    }

    private static async Task ExigirSinTareaEnCurso(string panelDir, CancellationToken ct)
    {
        var tarea = await LeerJsonOpcional(Path.Combine(panelDir, "state", "job.json"), ct);
        if (tarea is JsonElement el && el.TryGetProperty("status", out var statusProp) &&
            string.Equals(statusProp.GetString(), "running", StringComparison.OrdinalIgnoreCase))
        {
            throw new TutoriaError(409, "Ya hay una operación de respaldo o restauración en ejecución.");
        }
    }

    private async Task<string> EscribirComando(string panelDir, string action, string? snapshotId, string requestedBy, CancellationToken ct)
    {
        var requestsDir = Path.Combine(panelDir, "requests");
        Directory.CreateDirectory(requestsDir);
        var requestId = $"req-{clock.GetUtcNow():yyyyMMddTHHmmssZ}-{Guid.NewGuid():N}"[..36];
        var payload = JsonSerializer.Serialize(new
        {
            request_id = requestId,
            action,
            snapshot_id = snapshotId ?? "",
            requested_by = requestedBy,
            requested_at = clock.GetUtcNow().ToString("O"),
        });

        var temp = Path.Combine(requestsDir, $".tmp-{Guid.NewGuid():N}.json");
        var destino = Path.Combine(requestsDir, "command.json");
        await File.WriteAllTextAsync(temp, payload + "\n", ct);
        File.Move(temp, destino, overwrite: true);
        return requestId;
    }

    private static int LeerTiempoEstimado(JsonElement? catalogo)
    {
        if (catalogo is JsonElement el &&
            el.TryGetProperty("timings", out var timings) &&
            timings.TryGetProperty("total_drive_seconds", out var total) &&
            total.TryGetInt32(out var segs) && segs > 0)
        {
            return segs;
        }
        return 89;
    }

    private static bool EsRestauracionActiva(JsonElement? tarea) =>
        tarea is JsonElement el &&
        el.TryGetProperty("status", out var st) && string.Equals(st.GetString(), "running", StringComparison.OrdinalIgnoreCase) &&
        el.TryGetProperty("action", out var act) && string.Equals(act.GetString(), "restore", StringComparison.OrdinalIgnoreCase);

    private static async Task<JsonElement?> LeerJsonOpcional(string path, CancellationToken ct)
    {
        if (!File.Exists(path)) return null;
        for (var intento = 0; intento < 3; intento++)
        {
            try
            {
                await using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
                using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
                return doc.RootElement.Clone();
            }
            catch (IOException) when (intento < 2)
            {
                await Task.Delay(50, ct);
            }
            catch (JsonException)
            {
                return null;
            }
        }
        return null;
    }
}
