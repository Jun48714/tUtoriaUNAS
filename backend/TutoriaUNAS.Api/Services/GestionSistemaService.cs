using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using TutoriaUNAS.Api.Data;
using TutoriaUNAS.Api.Domain;
using TutoriaUNAS.Api.DTOs;
using TutoriaUNAS.Api.Entities;

namespace TutoriaUNAS.Api.Services;

public sealed class GestionSistemaService(TutoriaDbContext db, ITutoriaContext context, IEstadoTutoriaService estado) : IGestionSistemaService
{
    public async Task SolicitarCambio(SolicitudCambioInput r, CancellationToken ct)
    {
        var actor = await context.Actor(ct); TutoriaError.Exigir(actor.Rol == "estudiante", "Solo el estudiante puede presentar su solicitud.", 403);
        await using var tx = await context.Transaccion(actor, ct); var p = await context.Periodo(actor, ct);
        var a = await context.Asignacion(actor, actor.Id, p.SemestreId, ct);
        TutoriaError.Exigir(r.Motivo.Trim().Length is >= 10 and <= 2000, "Explica el motivo con entre 10 y 2000 caracteres.");
        TutoriaError.Exigir(!await db.SolicitudesCambio.AnyAsync(s => s.EstudianteId == actor.Id && s.SemestreId == p.SemestreId && s.Estado == "pendiente",
            ct),
            "Ya tienes una solicitud pendiente de respuesta.", 409);
        var solicitud = new SolicitudCambioEntity { Id = "CAM-" + Guid.NewGuid(), EstudianteId = actor.Id, TutorActualId = a.TutorId,
            EscuelaId = actor.EscuelaId, SemestreId = p.SemestreId, Motivo = r.Motivo.Trim(), Creado = context.Ahora };
        db.SolicitudesCambio.Add(solicitud); context.Auditar(actor, "solicitar-cambio-tutor", solicitud.Id, 1);
        await ComunicacionService.Notificar(db, context, actor.EscuelaId, [], "coordinacion", "cambio:" + solicitud.Id, "sistema",
            "Solicitud de cambio de tutor", "Hay una solicitud pendiente de revisión.", "/coordinacion/asignaciones", ct);
        await db.SaveChangesAsync(ct); await tx.CommitAsync(ct);
    }
    public async Task ResolverCambio(string id, ResolverSolicitudInput r, CancellationToken ct)
    {
        var actor = await context.Actor(ct); TutoriaError.Exigir(actor.Rol == "coordinacion", "Solo coordinación resuelve solicitudes.", 403);
        TutoriaError.Exigir(r.Respuesta.Trim().Length is >= 3 and <= 1000 && r.Decision is "aprobada" or "rechazada", "Indica la decisión y su respuesta.");
        var solicitud = await db.SolicitudesCambio.AsNoTracking().SingleOrDefaultAsync(s => s.Id == id && (actor.ConsultaInstitucional || s.EscuelaId == actor.EscuelaId),
            ct) ?? throw new TutoriaError(404, "Solicitud no disponible.");
        actor = actor.ParaEscuela(solicitud.EscuelaId);
        if (r.Decision == "aprobada")
        {
            TutoriaError.Exigir(!string.IsNullOrWhiteSpace(r.TutorId), "Selecciona el nuevo tutor.");
            var a = await db.Asignaciones.AsNoTracking().SingleAsync(a => a.EstudianteId == solicitud.EstudianteId && a.SemestreId == solicitud.SemestreId && a.Activa,
                ct);
            await estado.Asignar(new(solicitud.EstudianteId, r.TutorId!, a.Grupo, r.Respuesta.Trim(), r.AsignacionVersion, solicitud.Id, r.Version), ct);
            return;
        }
        await using var tx = await context.Transaccion(actor, ct);
        var s = await db.SolicitudesCambio.SingleAsync(s => s.Id == id, ct); TutoriaContext.Version(r.Version, s.Version);
        TutoriaError.Exigir(s.Estado == "pendiente", "La solicitud ya fue resuelta.", 409);
        s.Estado = "rechazada"; s.Respuesta = r.Respuesta.Trim(); s.ResueltoPor = actor.Usuario.Id; s.Resuelto = context.Ahora; s.Version++;
        context.Auditar(actor, "resolver-cambio-tutor", s.Id, s.Version);
        await ComunicacionService.Notificar(db, context, actor.EscuelaId, [s.EstudianteId], "estudiante", "cambio-resuelto:" + s.Id, "sistema",
            "Respuesta a tu solicitud de tutor", s.Respuesta, "/estudiante/tutor", ct);
        await db.SaveChangesAsync(ct); await tx.CommitAsync(ct);
    }
    public async Task<string> Actividad(string? id, ActividadInput r, CancellationToken ct)
    {
        var actor = await context.Actor(ct);
        if (actor.ConsultaInstitucional)
            actor = actor.ParaEscuela(id is null
                ? await db.Personas.AsNoTracking().Where(p => p.Id == r.ResponsableId && p.Tipo == "tutor").Select(p => p.EscuelaId).SingleOrDefaultAsync(ct)
                : await db.ActividadesPlan.AsNoTracking().Where(a => a.Id == id).Select(a => a.EscuelaId).SingleOrDefaultAsync(ct));
        actor.ExigirEscuelaParaGestion();
        await using var tx = await context.Transaccion(actor, ct); var p = await context.Periodo(actor, ct);
        await context.ExigirPeriodoAbierto(actor, ct);
        TutoriaError.Exigir(actor.Rol is "coordinacion" or "tutor", "Solo coordinación y los docentes tutores programan actividades.", 403);
        // Para el cronograma del plan basta el nombre de la actividad; problemática, objetivo y meta solo alimentan el informe F01.
        TutoriaError.Exigir(!string.IsNullOrWhiteSpace(r.Actividad) && new[] { r.Problematica, r.Objetivo, r.Actividad,
            r.Meta }.All(s => s is not null && s.Length <= 1000) && r.Evidencia.Length <= 2000 && r.Aprobacion.Length <= 500 &&
            SistemaService.FechaValida(r.FechaInicio) && SistemaService.FechaValida(r.FechaFin) && string.CompareOrdinal(r.FechaInicio,
                r.FechaFin) <= 0 && r.Avance is >= 0 and <= 100 && r.Estado is "planificada" or "en-ejecucion" or "culminada" or "reprogramada",
                "Revisa los datos, fechas y avance de la actividad.");
        TutoriaError.Exigir(r.Estado != "culminada" || (r.Avance == 100 && !string.IsNullOrWhiteSpace(r.Evidencia)),
            "Registra la evidencia y el avance completo de una actividad culminada.");
        TutoriaError.Exigir(await db.Personas.AnyAsync(p => p.Id == r.ResponsableId && p.Tipo == "tutor" && p.EscuelaId == actor.EscuelaId && p.Activa,
            ct),
            "El responsable debe ser un docente activo de tu escuela.", 403);
        // Las del periodo en curso y las que aún no empiezan (el Plan de Acción Tutorial del año siguiente se programa antes).
        var hoy = context.Hoy;
        var a = id is null ? new ActividadPlanEntity { Id = "PLAN-" + Guid.NewGuid(), EscuelaId = actor.EscuelaId, SemestreId = p.SemestreId,
            CreadoPor = actor.Id, Version = 0 } : await db.ActividadesPlan.SingleOrDefaultAsync(a => a.Id == id && a.EscuelaId == actor.EscuelaId
                && (a.SemestreId == p.SemestreId || a.FechaInicio.CompareTo(hoy) >= 0), ct) ?? throw new TutoriaError(404, "Actividad no disponible.");
        // Sin alcance en la petición (editor de coordinación anterior) se conserva el de la actividad.
        var alcance = r.Alcance ?? (id is null ? "escuela" : a.Alcance);
        TutoriaError.Exigir(alcance is "escuela" or "tutorados", "El alcance de la actividad no es válido.");
        TutoriaError.Exigir((id is null || PuedeGestionar(actor, a.Alcance, a.ResponsableId)) && PuedeGestionar(actor, alcance, r.ResponsableId),
            SinPermisoActividad, 403);
        await ExigirLimiteAnual(actor, a, id is null, alcance, r.FechaInicio[..4], ct);
        TutoriaContext.Version(r.Version, a.Version); if (id is null) db.ActividadesPlan.Add(a);
        a.Alcance = alcance;
        a.Problematica = r.Problematica.Trim();
        a.Objetivo = r.Objetivo.Trim();
        a.Actividad = r.Actividad.Trim();
        a.Meta = r.Meta.Trim();
        a.FechaInicio = r.FechaInicio;
        a.FechaFin = r.FechaFin;
        a.ResponsableId = r.ResponsableId;
        a.Evidencia = r.Evidencia.Trim();
        a.Aprobacion = r.Aprobacion.Trim();
        a.Avance = r.Avance;
        a.Estado = r.Estado;
        a.Version++;
        context.Auditar(actor, "guardar-actividad-plan", a.Id, a.Version);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return a.Id;
    }
    public async Task Seguimiento(string id, SeguimientoInput r, CancellationToken ct)
    {
        var actor = await context.Actor(ct);
        if (actor.ConsultaInstitucional)
            actor = actor.ParaEscuela(await db.Instrumentos.AsNoTracking().Where(d => d.Id == id
                && d.Formato == "F12").Select(d => d.EscuelaId).SingleOrDefaultAsync(ct));
        await using var tx = await context.Transaccion(actor, ct);
        TutoriaError.Exigir(actor.Rol == "coordinacion", "Coordinación registra la comunicación administrativa del área.", 403);
        await context.ExigirPeriodoAbierto(actor, ct);
        var d = await db.Instrumentos.SingleOrDefaultAsync(d => d.Id == id && d.Formato == "F12" && d.EscuelaId == actor.EscuelaId
            && (d.Estado == "enviado" || d.Estado == "aprobado"),
            ct) ?? throw new TutoriaError(404, "Derivación no disponible.");
        var s = await db.Seguimientos.SingleOrDefaultAsync(s => s.InstrumentoId == id, ct);
        TutoriaContext.Version(r.Version, s?.Version ?? 0);
        var transiciones = new Dictionary<string, string[]>
        {
            ["registrada"] = ["recibida", "cerrada"],
            ["recibida"] = ["citada", "en-atencion", "cerrada"],
            ["citada"] = ["en-atencion", "no-presentado", "cerrada"],
            ["en-atencion"] = ["atendida", "seguimiento"],
            ["atendida"] = ["seguimiento", "cerrada"],
            ["seguimiento"] = ["citada", "atendida", "cerrada"],
            ["no-presentado"] = ["citada", "cerrada"],
            ["cerrada"] = [],
        };
        var actual = s?.Estado ?? "registrada";
        TutoriaError.Exigir(transiciones.GetValueOrDefault(actual, []).Contains(r.Estado), "La transición no corresponde al estado actual.", 409);
        TutoriaError.Exigir(r.Nota.Trim().Length is >= 3 and <= 1000 && r.ResponsableArea.Trim().Length is >= 3 and <= 200
            && r.SiguienteAccion.Length <= 1000 && (r.RecomendacionComunicable?.Length ?? 0) <= 1000 &&
            (r.FechaCita is null || (SistemaService.FechaValida(r.FechaCita) && string.CompareOrdinal(r.FechaCita, context.Hoy) >= 0)) &&
            (r.VigenciaRecomendacion is null || SistemaService.FechaValida(r.VigenciaRecomendacion)) && (r.Estado != "citada" || r.FechaCita is not null),
                "Registra la comunicación administrativa y sus fechas. No incluyas información clínica.");
        if (s is null) { s = new() { Id = "SEG-" + id, InstrumentoId = id, EstudianteId = d.EstudianteId!, TutorId = d.TutorId,
            EscuelaId = d.EscuelaId, SemestreId = d.SemestreId,
            Area = JsonDatos.Leer<Dictionary<string, string>>(d.RespuestasJson).GetValueOrDefault("area", ""),
            Version = 0 }; db.Seguimientos.Add(s); }
        s.Estado = r.Estado;
        s.ResponsableArea = r.ResponsableArea.Trim();
        s.SiguienteAccion = r.SiguienteAccion.Trim();
        s.FechaCita = r.FechaCita;
        s.RecomendacionComunicable = r.RecomendacionComunicable?.Trim();
        s.VigenciaRecomendacion = r.VigenciaRecomendacion;
        s.Actualizado = context.Ahora;
        s.Version++;
        var history = JsonDatos.Leer<List<object>>(s.HistorialJson); history.Add(new { fecha = context.Ahora.ToString("O"), estado = s.Estado,
            nota = r.Nota.Trim(), responsable = actor.Dto.Name }); s.HistorialJson = JsonDatos.Serializar(history);
        context.Auditar(actor, "registrar-seguimiento-comunicable", s.Id, s.Version);
        await ComunicacionService.Notificar(db, context, actor.EscuelaId, [s.EstudianteId], "estudiante", $"seguimiento:{s.Id}:{s.Version}",
            "derivacion", "Actualización de tu solicitud de apoyo", "El área comunicó un nuevo estado administrativo.", "/estudiante/derivaciones",
            ct);
        await db.SaveChangesAsync(ct); await tx.CommitAsync(ct);
    }
    public async Task Inscribir(string id, bool inscribir, CancellationToken ct)
    {
        var actor = await context.Actor(ct); TutoriaError.Exigir(actor.Rol == "estudiante", "La inscripción corresponde al estudiante.", 403);
        await using var tx = await context.Transaccion(actor, ct);
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({"campana:" + id}, 0))", ct);
        var f = await db.Fuentes.SingleOrDefaultAsync(f => f.Tipo == "campanasSalud" && f.Id == id, ct) ?? throw new TutoriaError(404, "Actividad no disponible.");
        var data = JsonDatos.Elemento(f.DatosJson);
        TutoriaError.Exigir(data.GetProperty("escuelas").EnumerateArray().Any(e => e.GetString() == actor.EscuelaId), "La actividad no está dirigida a tu escuela.", 403);
        TutoriaError.Exigir(string.CompareOrdinal(data.GetProperty("fecha").GetString(), context.Hoy) >= 0, "La actividad ya finalizó.", 409);
        var item = await db.Inscripciones.FindAsync([id, actor.Id], ct);
        if (inscribir && item is null)
        {
            TutoriaError.Exigir(await db.Inscripciones.CountAsync(i => i.CampanaId == id,
                ct) + data.GetProperty("inscritos").GetInt32() < data.GetProperty("cupos").GetInt32(),
                "Ya no quedan cupos disponibles.", 409);
            db.Inscripciones.Add(new() { CampanaId = id, EstudianteId = actor.Id, Fecha = context.Ahora });
        }
        else if (!inscribir && item is not null) db.Inscripciones.Remove(item);
        context.Auditar(actor, inscribir ? "inscribir-actividad" : "cancelar-inscripcion", id, 0); await db.SaveChangesAsync(ct); await tx.CommitAsync(ct);
    }

    public async Task EliminarActividad(string id, int version, CancellationToken ct)
    {
        var actor = await context.Actor(ct);
        if (actor.ConsultaInstitucional)
            actor = actor.ParaEscuela(await db.ActividadesPlan.AsNoTracking().Where(a => a.Id == id).Select(a => a.EscuelaId).SingleOrDefaultAsync(ct));
        await using var tx = await context.Transaccion(actor, ct);
        await context.ExigirPeriodoAbierto(actor, ct);
        var p = await context.Periodo(actor, ct);
        var hoy = context.Hoy;
        var a = await db.ActividadesPlan.SingleOrDefaultAsync(a => a.Id == id && a.EscuelaId == actor.EscuelaId
            && (a.SemestreId == p.SemestreId || a.FechaInicio.CompareTo(hoy) >= 0), ct) ?? throw new TutoriaError(404, "Actividad no disponible.");
        TutoriaError.Exigir(PuedeGestionar(actor, a.Alcance, a.ResponsableId), SinPermisoActividad, 403);
        TutoriaContext.Version(version, a.Version);
        TutoriaError.Exigir(a.Estado == "planificada" && a.Avance == 0
            && !await db.Instrumentos.AnyAsync(d => d.EscuelaId == a.EscuelaId && d.SemestreId == a.SemestreId && d.Formato == "F01"
                && (d.Estado == "enviado" || d.Estado == "aprobado"), ct),
            "Solo se elimina una actividad sin ejecución ni informe enviado.", 409);
        db.ActividadesPlan.Remove(a); context.Auditar(actor, "eliminar-actividad-plan", id, a.Version); await db.SaveChangesAsync(ct); await tx.CommitAsync(ct);
    }

    /// <summary>Actividades que cada uno puede programar por año del plan; la administración no tiene límite.</summary>
    public const int LimiteTutor = 3, LimiteCoordinador = 5;

    /// <summary>
    /// Cuenta lo que el docente programó ese año con el mismo alcance. Solo se exige al crear, o al editar una suya que
    /// cambia de año o de alcance: así nadie queda bloqueado para corregir las que ya tiene.
    /// </summary>
    private async Task ExigirLimiteAnual(ActorTutoria actor, ActividadPlanEntity a, bool nueva, string alcance, string anio, CancellationToken ct)
    {
        if (actor.Rol == "coordinacion") return;
        if (!nueva && (a.CreadoPor != actor.Id || (a.Alcance == alcance && a.FechaInicio.StartsWith(anio, StringComparison.Ordinal)))) return;
        var limite = alcance == "tutorados" ? LimiteTutor : LimiteCoordinador;
        // Dos guardados a la vez no deben pasar el límite: se serializan por docente dentro de la transacción.
        await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({"actividades-plan:" + actor.Id}, 0))", ct);
        var programadas = await db.ActividadesPlan.CountAsync(x => x.EscuelaId == actor.EscuelaId && x.Alcance == alcance
            && x.CreadoPor == actor.Id && x.Id != a.Id && x.FechaInicio.StartsWith(anio), ct);
        TutoriaError.Exigir(programadas < limite, alcance == "tutorados"
            ? $"Ya programaste {limite} actividades con tus tutorados para {anio}: es el máximo por tutor."
            : $"Ya programaste {limite} actividades de la escuela para {anio}: es el máximo por tutor coordinador.", 409);
    }

    private const string SinPermisoActividad =
        "Las actividades de toda la escuela las programa coordinación o el tutor coordinador; las de tutorados, su propio docente tutor.";

    /// <summary>
    /// Coordinación gestiona todas; el tutor coordinador de escuela, las de toda la escuela; cada tutor, las que dirige con sus
    /// tutorados.
    /// </summary>
    public static bool PuedeGestionar(ActorTutoria actor, string alcance, string responsableId) =>
        actor.Rol == "coordinacion" ||
        (alcance == "escuela" ? actor.CoordinadorEscuela : actor.Rol == "tutor" && responsableId == actor.Id);
}
