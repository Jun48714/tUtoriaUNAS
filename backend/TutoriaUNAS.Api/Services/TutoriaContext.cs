using System.Globalization;
using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using TutoriaUNAS.Api.Data;
using TutoriaUNAS.Api.Domain;
using TutoriaUNAS.Api.Entities;
using TutoriaUNAS.Api.Services.Accounts;

namespace TutoriaUNAS.Api.Services;

/// <summary>Quién hace la solicitud actual (identidad, rol, permisos y escuela) y las reglas comunes de periodo, versión y auditoría.</summary>
public sealed class TutoriaContext(TutoriaDbContext db, IHttpContextAccessor accessor, TimeProvider clock) : ITutoriaContext
{
    private ActorTutoria? actorResuelto;

    public DateTimeOffset Ahora => clock.GetUtcNow();
    public string Hoy => JsonDatos.Fecha(Ahora);

    /// <summary>Abre una transacción que además bloquea (por escuela o por <paramref name="clave"/>) a quien intente la misma operación a la vez.</summary>
    public async Task<IDbContextTransaction> Transaccion(ActorTutoria actor, CancellationToken ct, string? clave = null)
    {
        var tx = await db.Database.BeginTransactionAsync(ct);
        try
        {
            await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({clave ?? actor.EscuelaId}, 0))", ct);
            return tx;
        }
        catch
        {
            await tx.DisposeAsync();
            throw;
        }
    }

    public async Task<ActorTutoria> Actor(CancellationToken ct)
    {
        if (actorResuelto is not null) return actorResuelto;
        var http = accessor.HttpContext;
        var principal = http?.User;
        if (principal?.Identity?.IsAuthenticated != true) throw new TutoriaError(401, "Inicia sesión para continuar.");

        var user = await BuscarUsuarioHabilitado(principal, ct);
        await ExigirSesionVigente(principal, user, ct);
        var persona = await db.Personas.SingleAsync(p => p.Id == user.PersonaId, ct);
        TutoriaError.Exigir(persona.Activa && persona.EscuelaId == user.EscuelaId, "La cuenta no tiene una vinculación vigente.", 403);

        var (escuelaSeleccionada, consultaInstitucional) = await ResolverAmbito(http!.Request.Query, user, ct);
        var permisos = await PermisosDelRol(user.Rol, ct);
        return actorResuelto = new(user, persona, permisos, escuelaSeleccionada, consultaInstitucional);
    }

    private async Task<UsuarioEntity> BuscarUsuarioHabilitado(ClaimsPrincipal principal, CancellationToken ct)
    {
        var subject = principal.FindFirstValue("sub");
        var issuer = principal.FindFirstValue("iss");
        var user = await db.Usuarios.SingleOrDefaultAsync(u => u.Subject == subject && u.Issuer == issuer && u.Activo, ct);
        if (user is null || !principal.IsInRole(user.Rol)) throw new TutoriaError(403, "La identidad no está habilitada en el padrón tutorial.");
        return user;
    }

    /// <summary>Un token emitido antes de que cambiara la habilitación de la cuenta deja de servir, y una cuenta sin verificar no entra.</summary>
    private async Task ExigirSesionVigente(ClaimsPrincipal principal, UsuarioEntity user, CancellationToken ct)
    {
        var emitidoLocalmente = user.Issuer is "local-development" or SeguridadCuenta.Issuer;
        var versionDelToken = principal.FindFirstValue("access_version");
        TutoriaError.Exigir(
            !emitidoLocalmente || versionDelToken == user.Version.ToString(CultureInfo.InvariantCulture),
            "Tu habilitación cambió. Vuelve a iniciar sesión.", 401);
        if (user.Issuer != SeguridadCuenta.Issuer) return;

        var cuentaActiva = await db.CredencialesCuenta.AnyAsync(c => c.UsuarioId == user.Id && c.Verificada && !c.CambioObligatorio, ct);
        TutoriaError.Exigir(cuentaActiva, "Verifica tu cuenta y establece tu contraseña para continuar.", 401);
    }

    /// <summary>Solo la administración institucional puede mirar otra escuela (<c>ambitoEscuela</c>) o todas a la vez (<c>ambitoInstitucional</c>).</summary>
    private async Task<(string? Escuela, bool Institucional)> ResolverAmbito(IQueryCollection query, UsuarioEntity user, CancellationToken ct)
    {
        var ambito = query["ambitoEscuela"];
        var institucional = query["ambitoInstitucional"];
        var esAdministracion = user.Rol == "coordinacion" && user.AdminInstitucional;

        if (institucional.Count > 0)
        {
            TutoriaError.Exigir(esAdministracion, "Solo administración puede consultar todas las escuelas.", 403);
            TutoriaError.Exigir(institucional.Count == 1 && institucional[0] == "true" && ambito.Count == 0, "Ámbito institucional inválido.");
        }

        string? escuelaSeleccionada = null;
        if (ambito.Count > 0)
        {
            TutoriaError.Exigir(esAdministracion, "Solo la administración institucional puede cambiar de escuela.", 403);
            escuelaSeleccionada = ambito.ToString();
            TutoriaError.Exigir(
                ambito.Count == 1 && escuelaSeleccionada.Length is > 0 and <= 80 &&
                    await db.Periodos.AnyAsync(p => p.Activo && p.EscuelaId == escuelaSeleccionada, ct),
                "La escuela seleccionada no tiene un periodo tutorial activo.", 400);
        }
        return (escuelaSeleccionada, institucional.Count > 0);
    }

    private async Task<Dictionary<string, string[]>> PermisosDelRol(string rol, CancellationToken ct)
    {
        var permisos = await db.Permisos.AsNoTracking().Where(p => p.Rol == rol).ToArrayAsync(ct);
        return permisos.ToDictionary(p => p.Recurso, p => JsonDatos.Leer<string[]>(p.AccionesJson));
    }

    public async Task<PeriodoEntity> Periodo(ActorTutoria actor, CancellationToken ct) =>
        await db.Periodos.SingleOrDefaultAsync(p => p.EscuelaId == actor.EscuelaId && p.Activo, ct)
            ?? throw new TutoriaError(409, "No hay un periodo tutorial activo para tu escuela.");

    public async Task ExigirPeriodoAbierto(ActorTutoria actor, CancellationToken ct)
    {
        var periodo = await Periodo(actor, ct);
        var cerrado = await db.ConfiguracionPeriodos.AnyAsync(c => c.PeriodoId == periodo.Id && c.Cerrado, ct);
        TutoriaError.Exigir(!cerrado, "El periodo está cerrado para escritura. Coordinación debe reabrirlo para registrar cambios.", 409);
    }

    public async Task<AsignacionEntity> Asignacion(ActorTutoria actor, string estudianteId, string semestre, CancellationToken ct)
    {
        var a = await db.Asignaciones.SingleOrDefaultAsync(a => a.EstudianteId == estudianteId && a.SemestreId == semestre && a.Activa, ct);
        TutoriaError.Exigir(
            a is not null && a.EscuelaId == actor.EscuelaId &&
                (actor.Rol == "coordinacion" || (actor.Rol == "estudiante" ? a.EstudianteId == actor.Id : a.TutorId == actor.Id)),
            "El estudiante no pertenece a tu ámbito de tutoría.", 403);

        var fichaActiva = await db.Personas.AnyAsync(p => p.Id == estudianteId && p.Tipo == "estudiante" && p.Activa && p.EscuelaId == actor.EscuelaId, ct);
        TutoriaError.Exigir(fichaActiva, "El estudiante no tiene una ficha activa en tu escuela.", 403);
        return a!;
    }

    public static void Version(int expected, int actual) =>
        TutoriaError.Exigir(expected == actual, "El registro cambió en otro cliente. Actualiza antes de volver a guardar.", 409);

    public void Auditar(ActorTutoria actor, string accion, string recurso, int version) => db.Auditoria.Add(new()
    {
        Fecha = Ahora,
        UsuarioId = actor.Usuario.Id,
        EscuelaId = actor.EscuelaId,
        Accion = accion,
        RecursoId = recurso,
        Version = version,
    });
}
