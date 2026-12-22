using System.Globalization;
using System.Security.Cryptography;
using Microsoft.EntityFrameworkCore;
using TutoriaUNAS.Api.Data;
using TutoriaUNAS.Api.Domain;
using TutoriaUNAS.Api.DTOs;
using TutoriaUNAS.Api.Entities;

namespace TutoriaUNAS.Api.Services;

/// <summary>
/// Gestión de Constancias de Cumplimiento de Actividades de Tutoría.
/// - Administración institucional: único rol autorizado para aprobar/emitir, anular y configurar la plantilla.
/// - Coordinador tutor de escuela (y coordinación sin administración): vista de solo lectura para ver qué le falta
///   a cada docente tutor de su escuela.
/// - Docente tutor: vista personal de sus requisitos cumplidos/faltantes y descarga de sus constancias emitidas.
/// </summary>
public sealed class ConstanciasService(TutoriaDbContext db, ITutoriaContext context) : IConstanciasService
{
    private const string AlfabetoCodigo = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    public async Task<PanelConstanciasDto> Panel(string? semestreId, CancellationToken ct)
    {
        var actor = await context.Actor(ct);
        TutoriaError.Exigir(actor.Rol is "coordinacion" or "tutor", "Las constancias de tutoría corresponden a docentes tutores y coordinación.", 403);

        var semestre = await ResolverSemestre(actor, semestreId, ct);
        var esSeguimientoEscuela = actor.Rol == "coordinacion" || actor.CoordinadorEscuela;
        var puedeGestionar = actor.AdminInstitucional;

        var ambitoPlantilla = actor.AdminInstitucional && actor.ConsultaInstitucional
            ? PlantillaConstancia.AmbitoInstitucional
            : actor.EscuelaId;
        var plantilla = await CargarPlantilla(ambitoPlantilla, ct);

        var catalogos = await CargarCatalogosAcademicos(ct);
        var escuelasEnAlcance = await EscuelasEnAlcance(actor, ct);
        var soloTutorId = esSeguimientoEscuela ? null : actor.Id;

        var asignaciones = await db.Asignaciones.AsNoTracking()
            .Where(a => a.SemestreId == semestre && a.Activa && escuelasEnAlcance.Contains(a.EscuelaId) && (soloTutorId == null || a.TutorId == soloTutorId))
            .Select(a => new { a.TutorId, a.EstudianteId, a.EscuelaId })
            .ToArrayAsync(ct);

        var informesF02 = await db.Instrumentos.AsNoTracking()
            .Where(d => d.Formato == "F02" && d.SemestreId == semestre && escuelasEnAlcance.Contains(d.EscuelaId) && (soloTutorId == null || d.TutorId == soloTutorId))
            .ToArrayAsync(ct);

        var tutorIdsLista = asignaciones.Select(a => a.TutorId)
            .Concat(informesF02.Select(i => i.TutorId))
            .ToList();
        if (actor.Rol == "tutor") tutorIdsLista.Add(actor.Id);
        var tutorIds = tutorIdsLista.Distinct(StringComparer.Ordinal).ToArray();

        var tutores = tutorIds.Length == 0
            ? []
            : await db.Personas.AsNoTracking()
                .Where(p => tutorIds.Contains(p.Id))
                .ToDictionaryAsync(p => p.Id, StringComparer.Ordinal, ct);

        var contactos = tutorIds.Length == 0
            ? []
            : await db.Contactos.AsNoTracking()
                .Where(c => tutorIds.Contains(c.PersonaId))
                .ToDictionaryAsync(c => c.PersonaId, StringComparer.Ordinal, ct);

        var sesiones = tutorIds.Length == 0
            ? []
            : await db.Sesiones.AsNoTracking()
                .Include(s => s.Asistentes)
                .Where(s => s.SemestreId == semestre && s.Estado == "realizada" && s.AsistenciaConfirmada && tutorIds.Contains(s.TutorId))
                .ToArrayAsync(ct);

        var constanciasEscuelaEntidades = esSeguimientoEscuela
            ? await db.ConstanciasTutoria.AsNoTracking()
                .Where(c => c.SemestreId == semestre && escuelasEnAlcance.Contains(c.EscuelaId))
                .OrderByDescending(c => c.EmitidoEn)
                .ToArrayAsync(ct)
            : [];

        var misConstanciasEntidades = actor.Rol == "tutor"
            ? await db.ConstanciasTutoria.AsNoTracking()
                .Where(c => c.TutorId == actor.Id)
                .OrderByDescending(c => c.EmitidoEn)
                .ToArrayAsync(ct)
            : [];

        var constanciasSemestreParaCruzar = esSeguimientoEscuela
            ? constanciasEscuelaEntidades
            : misConstanciasEntidades.Where(c => c.SemestreId == semestre).ToArray();

        var vigentesPorTutor = constanciasSemestreParaCruzar
            .Where(c => c.Estado == "vigente")
            .GroupBy(c => c.TutorId, StringComparer.Ordinal)
            .ToDictionary(g => g.Key, g => g.First(), StringComparer.Ordinal);

        var informesPorTutor = informesF02
            .GroupBy(i => i.TutorId, StringComparer.Ordinal)
            .ToDictionary(g => g.Key, g => g.OrderByDescending(x => x.Actualizado).First(), StringComparer.Ordinal);

        var asignadosPorTutor = asignaciones
            .GroupBy(a => a.TutorId, StringComparer.Ordinal)
            .ToDictionary(g => g.Key, g => g.Select(x => x.EstudianteId).Distinct(StringComparer.Ordinal).Count(), StringComparer.Ordinal);

        var elegibles = new List<ElegibleConstanciaDto>(tutorIds.Length);
        foreach (var tutorId in tutorIds)
        {
            if (!tutores.TryGetValue(tutorId, out var persona)) continue;
            var escuelaId = informesPorTutor.TryGetValue(tutorId, out var informe)
                ? informe.EscuelaId
                : asignaciones.FirstOrDefault(a => a.TutorId == tutorId)?.EscuelaId ?? persona.EscuelaId;
            var infoEscuela = ResolverEscuela(catalogos, escuelaId);
            var sesionesTutor = sesiones.Where(s => s.TutorId == tutorId).ToArray();
            var individuales = sesionesTutor.Count(s => s.Tipo == "individual");
            var grupales = sesionesTutor.Count(s => s.Tipo == "grupal");
            var atendidos = sesionesTutor
                .SelectMany(s => s.Asistentes)
                .Where(a => a.Estado is "asistio" or "tarde")
                .Select(a => a.EstudianteId)
                .Distinct(StringComparer.Ordinal)
                .Count();
            var estudiantesAsignados = asignadosPorTutor.GetValueOrDefault(tutorId, 0);

            vigentesPorTutor.TryGetValue(tutorId, out var constanciaVigente);
            var estadoInforme = informe?.Estado ?? "sin-informe";
            var estadoElegibilidad = constanciaVigente is not null
                ? "emitida"
                : estadoInforme switch
                {
                    "aprobado" => "elegible",
                    "enviado" => "pendiente-validacion",
                    "observado" => "observado",
                    "borrador" or "no-iniciado" => "en-borrador",
                    _ => "sin-informe",
                };

            var correo = contactos.TryGetValue(tutorId, out var contacto) && !string.IsNullOrWhiteSpace(contacto.Correo)
                ? contacto.Correo
                : JsonDatos.Texto(persona.DatosJson, "correo");

            var esPropio = actor.Rol == "tutor" && tutorId == actor.Id;
            var (requisitos, faltantes) = ConstruirRequisitos(
                semestre,
                estudiantesAsignados,
                individuales,
                grupales,
                atendidos,
                estadoInforme,
                informe?.Enviado is { } env ? JsonDatos.Fecha(env) : null,
                informe?.RevisadoPor,
                constanciaVigente,
                esPropio,
                puedeGestionar);

            elegibles.Add(new ElegibleConstanciaDto(
                tutorId,
                NombrePersona(persona),
                JsonDatos.Texto(persona.DatosJson, "codigo"),
                correo,
                escuelaId,
                infoEscuela.EscuelaNombre,
                infoEscuela.FacultadNombre,
                semestre,
                estudiantesAsignados,
                informe?.Id,
                estadoInforme,
                informe?.Enviado is { } enviadoFecha ? JsonDatos.Fecha(enviadoFecha) : null,
                informe?.RevisadoPor,
                individuales,
                grupales,
                atendidos,
                estadoElegibilidad,
                SugerirActividades(individuales, grupales, plantilla.TextoActividadesBase),
                constanciaVigente?.Id,
                constanciaVigente?.NumeroConstancia,
                requisitos,
                faltantes));
        }

        var ordenElegibles = elegibles
            .OrderBy(e => OrdenEstado(e.EstadoElegibilidad))
            .ThenBy(e => e.DocenteNombre, StringComparer.CurrentCultureIgnoreCase)
            .ToArray();

        var miSeguimiento = actor.Rol == "tutor"
            ? ordenElegibles.FirstOrDefault(e => e.TutorId == actor.Id)
            : null;

        var constanciasSalida = esSeguimientoEscuela
            ? constanciasEscuelaEntidades.Select(ToDto).ToArray()
            : misConstanciasEntidades.Select(ToDto).ToArray();

        return new PanelConstanciasDto(
            semestre,
            actor.ConsultaInstitucional ? null : actor.EscuelaId,
            plantilla,
            ordenElegibles,
            constanciasSalida,
            miSeguimiento,
            [.. misConstanciasEntidades.Select(ToDto)],
            esSeguimientoEscuela,
            puedeGestionar,
            puedeGestionar);
    }

    public async Task<PlantillaConstanciaDto> GuardarPlantilla(GuardarPlantillaConstanciaDto input, CancellationToken ct)
    {
        var actor = await context.Actor(ct);
        TutoriaError.Exigir(actor.AdminInstitucional, "Solo la administración institucional puede configurar la plantilla de constancias.", 403);

        var ambito = actor.ConsultaInstitucional ? PlantillaConstancia.AmbitoInstitucional : actor.EscuelaId;
        var decenio = Limpiar(input.Decenio);
        var nombreAnio = Limpiar(input.NombreAnio);
        var resolucion = Limpiar(input.Resolucion);
        var ciudad = Limpiar(input.CiudadEmision);
        var cargoSuscribe = Limpiar(input.CargoSuscribe);
        var textoActividades = Limpiar(input.TextoActividadesBase);
        var logoUrl = string.IsNullOrWhiteSpace(input.LogoDerechoUrl) ? null : input.LogoDerechoUrl.Trim();

        var errores = new Dictionary<string, string[]>();
        if (decenio.Length is < 3 or > 240) errores["decenio"] = ["Indica el lema del decenio (3 a 240 caracteres)."];
        if (nombreAnio.Length is < 3 or > 240) errores["nombreAnio"] = ["Indica la denominación oficial del año (3 a 240 caracteres)."];
        if (resolucion.Length is < 3 or > 160) errores["resolucion"] = ["Indica la resolución normativa vigente."];
        if (ciudad.Length is < 2 or > 120) errores["ciudadEmision"] = ["Indica la ciudad de emisión."];
        if (cargoSuscribe.Length is < 5 or > 280) errores["cargoSuscribe"] = ["Indica el cargo institucional que suscribe la constancia."];
        if (textoActividades.Length is < 5 or > 320) errores["textoActividadesBase"] = ["Indica el texto base de actividades acreditadas."];
        if (!PlantillaConstancia.UrlLogoValida(logoUrl)) errores["logoDerechoUrl"] = ["Usa una ruta interna (/assets/...) o URL HTTPS válida para el logo."];
        if (input.Firmantes is null || input.Firmantes.Length is < 1 or > 4)
            errores["firmantes"] = ["Configura entre 1 y 4 autoridades firmantes."];
        else if (input.Firmantes.Any(f => string.IsNullOrWhiteSpace(f.Cargo) || f.Cargo.Trim().Length > 140 || (f.Nombre?.Trim().Length ?? 0) > 140))
            errores["firmantes"] = ["Cada firmante debe indicar su cargo institucional (máx. 140 caracteres)."];
        if (errores.Count > 0) throw new TutoriaError(400, "Revisa la configuración de la constancia.", errores);

        var firmantesLimpios = input.Firmantes!
            .Select((f, idx) => new FirmanteConstanciaDto(
                idx + 1,
                Limpiar(f.Nombre),
                Limpiar(f.Cargo),
                string.IsNullOrWhiteSpace(f.Subtitulo) ? null : Limpiar(f.Subtitulo),
                f.TipoFirma is "digital" or "sello" ? f.TipoFirma : "sello"))
            .ToArray();

        await using var tx = await context.Transaccion(actor, ct, "plantilla-constancia:" + ambito);
        var entidad = await db.PlantillasConstancia.SingleOrDefaultAsync(p => p.Ambito == ambito, ct);
        TutoriaContext.Version(input.Version, entidad?.Version ?? 0);
        if (entidad is null)
        {
            entidad = new PlantillaConstanciaEntity { Ambito = ambito, Version = 0 };
            db.PlantillasConstancia.Add(entidad);
        }

        entidad.Decenio = decenio;
        entidad.NombreAnio = nombreAnio;
        entidad.Resolucion = resolucion;
        entidad.CiudadEmision = ciudad;
        entidad.CargoSuscribe = cargoSuscribe;
        entidad.TextoActividadesBase = textoActividades;
        entidad.LogoDerechoUrl = logoUrl;
        entidad.FirmantesJson = JsonDatos.Serializar(firmantesLimpios);
        entidad.Actualizado = context.Ahora;
        entidad.ActualizadoPor = actor.Usuario.Id;
        entidad.Version++;

        context.Auditar(actor, "configurar-constancia", ambito, entidad.Version);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        return ToPlantillaDto(entidad, heredada: false);
    }

    public async Task<ConstanciaDto> Emitir(EmitirConstanciaDto input, CancellationToken ct)
    {
        var actor = await context.Actor(ct);
        TutoriaError.Exigir(actor.AdminInstitucional, "Solo la administración institucional puede aprobar y emitir constancias de tutoría.", 403);

        var tutorId = Limpiar(input.TutorId);
        var semestreId = Limpiar(input.SemestreId);
        var numeroOficio = Limpiar(input.NumeroOficio);
        var errores = new Dictionary<string, string[]>();
        if (tutorId.Length == 0) errores["tutorId"] = ["Selecciona el docente tutor."];
        if (semestreId.Length == 0) errores["semestreId"] = ["Selecciona el semestre académico."];
        if (numeroOficio.Length is < 3 or > 140) errores["numeroOficio"] = ["Indica el número de oficio que sustenta el cumplimiento (3 a 140 caracteres)."];
        if (errores.Count > 0) throw new TutoriaError(400, "Completa los datos requeridos para emitir la constancia.", errores);

        var tutor = await db.Personas.AsNoTracking().SingleOrDefaultAsync(p => p.Id == tutorId && p.Tipo == "tutor", ct)
            ?? throw new TutoriaError(404, "Docente tutor no encontrado.");

        var informe = await db.Instrumentos.AsNoTracking()
            .Where(d => d.Formato == "F02" && d.TutorId == tutorId && d.SemestreId == semestreId)
            .OrderByDescending(d => d.Actualizado)
            .FirstOrDefaultAsync(ct);

        var escuelaId = informe?.EscuelaId ?? tutor.EscuelaId;
        if (!actor.ConsultaInstitucional)
        {
            TutoriaError.Exigir(escuelaId == actor.EscuelaId, "El docente tutor no pertenece a la escuela seleccionada.", 403);
        }
        else
        {
            actor = actor.ParaEscuela(escuelaId);
        }

        // Regla obligatoria: solo tras presentación Y aprobación del informe semestral F02.
        TutoriaError.Exigir(
            informe is not null && informe.Estado == "aprobado",
            informe is null
                ? "El docente tutor aún no registra su informe semestral de tutoría (F02) para este semestre."
                : $"El informe semestral (F02) del docente tutor se encuentra en estado «{informe.Estado}». Administración debe validarlo y aprobarlo antes de emitir la constancia.",
            409);

        var fechaEmision = context.Hoy;
        var anio = int.TryParse(fechaEmision.AsSpan(0, 4), NumberStyles.None, CultureInfo.InvariantCulture, out var parsedYear)
            ? parsedYear
            : context.Ahora.Year;

        await using var tx = await context.Transaccion(actor, ct, $"constancias:{escuelaId}:{anio}");

        var existeVigente = await db.ConstanciasTutoria
            .AnyAsync(c => c.TutorId == tutorId && c.SemestreId == semestreId && c.Estado == "vigente", ct);
        TutoriaError.Exigir(!existeVigente, "Ya existe una constancia vigente para este docente tutor en el semestre seleccionado.", 409);

        var plantilla = await CargarPlantilla(escuelaId, ct);
        var catalogos = await CargarCatalogosAcademicos(ct);
        var infoEscuela = ResolverEscuela(catalogos, escuelaId);

        var sesiones = await db.Sesiones.AsNoTracking()
            .Include(s => s.Asistentes)
            .Where(s => s.TutorId == tutorId && s.SemestreId == semestreId && s.Estado == "realizada" && s.AsistenciaConfirmada)
            .ToArrayAsync(ct);
        var individuales = sesiones.Count(s => s.Tipo == "individual");
        var grupales = sesiones.Count(s => s.Tipo == "grupal");
        var atendidos = sesiones.SelectMany(s => s.Asistentes)
            .Where(a => a.Estado is "asistio" or "tarde")
            .Select(a => a.EstudianteId)
            .Distinct(StringComparer.Ordinal)
            .Count();

        var actividades = string.IsNullOrWhiteSpace(input.ActividadesAcreditadas)
            ? SugerirActividades(individuales, grupales, plantilla.TextoActividadesBase)
            : Limpiar(input.ActividadesAcreditadas);
        TutoriaError.Exigir(actividades.Length is >= 5 and <= 320, "Las actividades acreditadas deben tener entre 5 y 320 caracteres.");

        var tratamiento = string.IsNullOrWhiteSpace(input.TratamientoDocente)
            ? ResolverTratamiento(tutor)
            : Limpiar(input.TratamientoDocente);
        TutoriaError.Exigir(tratamiento.Length is >= 1 and <= 40, "El tratamiento del docente admite hasta 40 caracteres.");

        var ultimoCorrelativo = await db.ConstanciasTutoria
            .Where(c => c.EscuelaId == escuelaId && c.Anio == anio)
            .MaxAsync(c => (int?)c.Correlativo, ct) ?? 0;
        var correlativo = ultimoCorrelativo + 1;

        var siglaEscuela = PlantillaConstancia.SiglaEscuela(infoEscuela.EscuelaAbreviatura, escuelaId);
        var siglaFacultad = PlantillaConstancia.SiglaFacultad(infoEscuela.FacultadAbreviatura, infoEscuela.FacultadNombre);
        var numeroConstancia = PlantillaConstancia.NumeroConstancia(correlativo, anio, siglaEscuela, siglaFacultad);
        var codigoVerificacion = await GenerarCodigoUnico(ct);

        var instantanea = new ConstanciaInstantaneaDto(
            PlantillaConstancia.Institucion,
            infoEscuela.FacultadNombre,
            siglaFacultad,
            infoEscuela.EscuelaNombre,
            siglaEscuela,
            plantilla.Decenio,
            plantilla.NombreAnio,
            plantilla.Resolucion,
            plantilla.CiudadEmision,
            PlantillaConstancia.ResolverTokens(plantilla.CargoSuscribe, infoEscuela.FacultadNombre, infoEscuela.EscuelaNombre),
            tratamiento,
            NombrePersona(tutor),
            JsonDatos.Texto(tutor.DatosJson, "codigo"),
            semestreId,
            numeroOficio,
            actividades,
            plantilla.LogoDerechoUrl,
            plantilla.Firmantes,
            individuales,
            grupales,
            atendidos,
            informe!.RevisadoPor,
            JsonDatos.Fecha(informe.Actualizado));

        var entidad = new ConstanciaTutoriaEntity
        {
            Id = $"CONST-{anio}-{Guid.NewGuid().ToString("N")[..10].ToUpperInvariant()}",
            CodigoVerificacion = codigoVerificacion,
            NumeroConstancia = numeroConstancia,
            Correlativo = correlativo,
            Anio = anio,
            SemestreId = semestreId,
            EscuelaId = escuelaId,
            FacultadId = infoEscuela.FacultadId,
            TutorId = tutorId,
            InformeId = informe.Id,
            NumeroOficio = numeroOficio,
            ActividadesAcreditadas = actividades,
            TratamientoDocente = tratamiento,
            Estado = "vigente",
            InstantaneaJson = JsonDatos.Serializar(instantanea),
            FechaEmision = fechaEmision,
            EmitidoPor = actor.Dto.Name,
            EmitidoEn = context.Ahora,
            Version = 1,
        };

        db.ConstanciasTutoria.Add(entidad);
        context.Auditar(actor, "emitir-constancia", entidad.Id, entidad.Version);

        await ComunicacionService.Notificar(
            db,
            context,
            escuelaId,
            [tutorId],
            "tutor",
            $"constancia-emitida:{entidad.Id}",
            "instrumento",
            "Constancia de tutoría emitida",
            $"Administración aprobó y emitió tu Constancia N.° {numeroConstancia} del semestre {semestreId}.",
            "/tutor/constancias",
            ct);

        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        return ToDto(entidad);
    }

    public async Task<ConstanciaDto> Anular(string id, AnularConstanciaDto input, CancellationToken ct)
    {
        var actor = await context.Actor(ct);
        TutoriaError.Exigir(actor.AdminInstitucional, "Solo la administración institucional puede anular una constancia emitida.", 403);

        var motivo = Limpiar(input.Motivo);
        TutoriaError.Exigir(motivo.Length is >= 5 and <= 400, "Indica el motivo de anulación (5 a 400 caracteres).");

        var actual = await db.ConstanciasTutoria.SingleOrDefaultAsync(c => c.Id == id, ct)
            ?? throw new TutoriaError(404, "Constancia no encontrada.");
        if (!actor.ConsultaInstitucional)
            TutoriaError.Exigir(actual.EscuelaId == actor.EscuelaId, "La constancia pertenece a otra escuela.", 403);
        else
            actor = actor.ParaEscuela(actual.EscuelaId);

        await using var tx = await context.Transaccion(actor, ct, $"constancia:{id}");
        var entidad = await db.ConstanciasTutoria.SingleAsync(c => c.Id == id, ct);
        TutoriaContext.Version(input.Version, entidad.Version);
        TutoriaError.Exigir(entidad.Estado == "vigente", "La constancia ya se encuentra anulada.", 409);

        entidad.Estado = "anulada";
        entidad.MotivoAnulacion = motivo;
        entidad.AnuladoPor = actor.Dto.Name;
        entidad.AnuladoEn = context.Ahora;
        entidad.Version++;

        context.Auditar(actor, "anular-constancia", entidad.Id, entidad.Version);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);

        return ToDto(entidad);
    }

    public async Task<ConstanciaDto> Obtener(string id, CancellationToken ct)
    {
        var actor = await context.Actor(ct);
        TutoriaError.Exigir(actor.Rol is "coordinacion" or "tutor", "Sin acceso a constancias.", 403);

        var entidad = await db.ConstanciasTutoria.AsNoTracking().SingleOrDefaultAsync(c => c.Id == id, ct)
            ?? throw new TutoriaError(404, "Constancia no encontrada.");
        if (actor.Rol == "tutor")
        {
            var permitida = entidad.TutorId == actor.Id || (actor.CoordinadorEscuela && entidad.EscuelaId == actor.EscuelaId);
            TutoriaError.Exigir(permitida, "Solo puedes consultar tus propias constancias.", 403);
        }
        else if (!actor.ConsultaInstitucional)
        {
            TutoriaError.Exigir(entidad.EscuelaId == actor.EscuelaId, "La constancia pertenece a otra escuela.", 403);
        }

        return ToDto(entidad);
    }

    public async Task<VerificacionConstanciaDto> VerificarPublica(string codigo, CancellationToken ct)
    {
        var limpio = Limpiar(codigo).ToUpperInvariant();
        TutoriaError.Exigir(limpio.Length is >= 6 and <= 80, "Código de verificación inválido.");

        var entidad = await db.ConstanciasTutoria.AsNoTracking()
            .SingleOrDefaultAsync(c => c.CodigoVerificacion == limpio || c.NumeroConstancia == limpio, ct)
            ?? throw new TutoriaError(404, "No se encontró ninguna constancia registrada con ese código.");

        var doc = JsonDatos.Leer<ConstanciaInstantaneaDto>(entidad.InstantaneaJson);
        return new VerificacionConstanciaDto(
            entidad.Estado == "vigente",
            entidad.Estado,
            entidad.NumeroConstancia,
            entidad.CodigoVerificacion,
            doc.Institucion,
            doc.FacultadNombre,
            doc.EscuelaNombre,
            doc.DocenteNombre,
            entidad.SemestreId,
            entidad.NumeroOficio,
            entidad.ActividadesAcreditadas,
            entidad.FechaEmision,
            entidad.MotivoAnulacion,
            entidad.AnuladoEn is { } anulado ? JsonDatos.Fecha(anulado) : null);
    }

    private static (RequisitoConstanciaDto[] Requisitos, string[] Faltantes) ConstruirRequisitos(
        string semestre,
        int estudiantesAsignados,
        int individuales,
        int grupales,
        int atendidos,
        string estadoInforme,
        string? informeEnviado,
        string? informeRevisadoPor,
        ConstanciaTutoriaEntity? vigente,
        bool esPropio,
        bool puedeGestionar)
    {
        var tieneAsignados = estudiantesAsignados > 0;
        var totalSesiones = individuales + grupales;
        var tieneSesiones = totalSesiones > 0;
        var informeEnviadoOk = estadoInforme is "enviado" or "aprobado";
        var informeAprobadoOk = estadoInforme == "aprobado";
        var emitidaOk = vigente is not null;

        var reqAsignaciones = new RequisitoConstanciaDto(
            "asignaciones",
            "Tutorados asignados en el semestre",
            tieneAsignados,
            tieneAsignados ? "cumplido" : "pendiente",
            tieneAsignados
                ? $"{estudiantesAsignados} estudiante{(estudiantesAsignados == 1 ? "" : "s")} asignado{(estudiantesAsignados == 1 ? "" : "s")} en {semestre}."
                : $"Aún no registra estudiantes asignados en {semestre}.",
            esPropio && !tieneAsignados ? "/tutor/tutorados" : null);

        var reqSesiones = new RequisitoConstanciaDto(
            "sesiones",
            "Sesiones de tutoría con asistencia confirmada",
            tieneSesiones,
            tieneSesiones ? "cumplido" : "pendiente",
            tieneSesiones
                ? $"{totalSesiones} sesi{(totalSesiones == 1 ? "ón" : "ones")} confirmada{(totalSesiones == 1 ? "" : "s")} ({individuales} ind. · {grupales} grup. · {atendidos} atendido{(atendidos == 1 ? "" : "s")})."
                : "Falta finalizar al menos una sesión y confirmar su asistencia.",
            esPropio && !tieneSesiones ? "/tutor/sesiones" : null);

        var (estadoEnvio, detalleEnvio) = estadoInforme switch
        {
            "aprobado" or "enviado" => ("cumplido", informeEnviado is not null ? $"Informe F02 presentado el {informeEnviado}." : "Informe F02 presentado."),
            "observado" => ("observado", "El informe F02 fue observado. Debe subsanarse y volver a enviarse."),
            "borrador" or "no-iniciado" => ("en-curso", "Informe F02 iniciado en borrador; falta completarlo y enviarlo."),
            _ => ("pendiente", "Falta completar y presentar el Informe Semestral de Tutoría (F02)."),
        };
        var reqEnvio = new RequisitoConstanciaDto(
            "informe-enviado",
            "Presentación del Informe Semestral (F02)",
            informeEnviadoOk,
            estadoEnvio,
            detalleEnvio,
            esPropio && !informeEnviadoOk ? "/tutor/instrumentos?ambito=propios" : null);

        var (estadoAprobacion, detalleAprobacion) = estadoInforme switch
        {
            "aprobado" => ("cumplido", !string.IsNullOrWhiteSpace(informeRevisadoPor) ? $"Validado y aprobado por {informeRevisadoPor}." : "Validado y aprobado por Administración."),
            "enviado" => ("en-curso", "En revisión: falta la validación y aprobación por parte de Administración."),
            "observado" => ("observado", "En espera de que el docente subsane las observaciones del F02."),
            _ => ("pendiente", "Se habilita una vez presentado el informe F02."),
        };
        var reqAprobacion = new RequisitoConstanciaDto(
            "informe-aprobado",
            "Aprobación del Informe F02 por Administración",
            informeAprobadoOk,
            estadoAprobacion,
            detalleAprobacion,
            puedeGestionar && estadoInforme == "enviado" ? "/coordinacion/revisiones" : null);

        var (estadoEmision, detalleEmision) = emitidaOk
            ? ("cumplido", $"Constancia N.° {vigente!.NumeroConstancia} emitida el {vigente.FechaEmision}.")
            : informeAprobadoOk
                ? ("en-curso", "Requisitos cumplidos. Lista para emisión oficial por Administración.")
                : ("pendiente", "Se habilita tras la aprobación del informe F02.");
        var reqEmision = new RequisitoConstanciaDto(
            "emision",
            "Emisión oficial de la constancia",
            emitidaOk,
            estadoEmision,
            detalleEmision);

        var faltantes = new List<string>();
        if (!emitidaOk)
        {
            if (!tieneAsignados) faltantes.Add("Contar con tutorados asignados");
            if (!tieneSesiones) faltantes.Add("Confirmar asistencia de sesiones");
            if (!informeEnviadoOk)
                faltantes.Add(estadoInforme == "observado" ? "Subsanar observaciones del informe F02" : "Presentar informe semestral F02");
            else if (!informeAprobadoOk)
                faltantes.Add("Aprobación del informe F02 por Administración");
            else
                faltantes.Add("Emisión de constancia por Administración");
        }

        return ([reqAsignaciones, reqSesiones, reqEnvio, reqAprobacion, reqEmision], [.. faltantes]);
    }

    private async Task<string> ResolverSemestre(ActorTutoria actor, string? semestreId, CancellationToken ct)
    {
        if (!string.IsNullOrWhiteSpace(semestreId)) return semestreId.Trim();
        if (!actor.ConsultaInstitucional)
        {
            var propio = await db.Periodos.AsNoTracking()
                .Where(p => p.EscuelaId == actor.EscuelaId && p.Activo)
                .Select(p => p.SemestreId)
                .FirstOrDefaultAsync(ct);
            if (!string.IsNullOrWhiteSpace(propio)) return propio;
        }
        return await db.Periodos.AsNoTracking()
            .Where(p => p.Activo)
            .OrderByDescending(p => p.SemestreId)
            .Select(p => p.SemestreId)
            .FirstOrDefaultAsync(ct) ?? "2026-II";
    }

    private async Task<string[]> EscuelasEnAlcance(ActorTutoria actor, CancellationToken ct)
    {
        if (!actor.ConsultaInstitucional) return [actor.EscuelaId];
        return await db.Periodos.AsNoTracking()
            .Where(p => p.Activo)
            .Select(p => p.EscuelaId)
            .Distinct()
            .ToArrayAsync(ct);
    }

    private async Task<PlantillaConstanciaDto> CargarPlantilla(string ambito, CancellationToken ct)
    {
        var propia = await db.PlantillasConstancia.AsNoTracking().SingleOrDefaultAsync(p => p.Ambito == ambito, ct);
        if (propia is not null) return ToPlantillaDto(propia, heredada: false);

        if (ambito != PlantillaConstancia.AmbitoInstitucional)
        {
            var global = await db.PlantillasConstancia.AsNoTracking()
                .SingleOrDefaultAsync(p => p.Ambito == PlantillaConstancia.AmbitoInstitucional, ct);
            if (global is not null) return ToPlantillaDto(global, heredada: true) with { Ambito = ambito, Version = 0 };
        }

        return PlantillaConstancia.PorDefecto(ambito, heredada: true);
    }

    private sealed record InfoEscuela(string EscuelaNombre, string EscuelaAbreviatura, string FacultadId, string FacultadNombre, string FacultadAbreviatura);

    private sealed record CatalogosAcademicos(
        Dictionary<string, (string Nombre, string Abreviatura, string FacultadId)> Escuelas,
        Dictionary<string, (string Nombre, string Abreviatura)> Facultades,
        Dictionary<string, string> FacultadesPat);

    private async Task<CatalogosAcademicos> CargarCatalogosAcademicos(CancellationToken ct)
    {
        var filas = await db.Catalogos.AsNoTracking()
            .Where(c => c.Tipo == "escuelas" || c.Tipo == "facultades")
            .ToArrayAsync(ct);

        var escuelas = new Dictionary<string, (string, string, string)>(StringComparer.Ordinal);
        var facultades = new Dictionary<string, (string, string)>(StringComparer.Ordinal);
        foreach (var fila in filas)
        {
            if (fila.Tipo == "escuelas")
            {
                escuelas[fila.Id] = (
                    JsonDatos.Texto(fila.DatosJson, "nombre"),
                    JsonDatos.Texto(fila.DatosJson, "abreviatura"),
                    JsonDatos.Texto(fila.DatosJson, "facultadId"));
            }
            else if (fila.Tipo == "facultades")
            {
                facultades[fila.Id] = (
                    JsonDatos.Texto(fila.DatosJson, "nombre"),
                    JsonDatos.Texto(fila.DatosJson, "abreviatura"));
            }
        }

        var planes = await db.PlanesAccionTutorial.AsNoTracking()
            .OrderByDescending(p => p.Anio)
            .Select(p => new { p.EscuelaId, p.TextosJson })
            .ToArrayAsync(ct);
        var facultadesPat = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var plan in planes)
        {
            if (facultadesPat.ContainsKey(plan.EscuelaId)) continue;
            var fac = JsonDatos.Texto(plan.TextosJson, PlantillaPlanAccion.Facultad);
            if (!string.IsNullOrWhiteSpace(fac)) facultadesPat[plan.EscuelaId] = fac.Trim();
        }

        return new CatalogosAcademicos(escuelas, facultades, facultadesPat);
    }

    private static InfoEscuela ResolverEscuela(CatalogosAcademicos catalogos, string escuelaId)
    {
        catalogos.Escuelas.TryGetValue(escuelaId, out var esc);
        var escuelaNombre = string.IsNullOrWhiteSpace(esc.Nombre) ? escuelaId : esc.Nombre;
        var escuelaAbrev = esc.Abreviatura ?? "";
        var facultadId = esc.FacultadId ?? "";

        string facultadNombre = "";
        string facultadAbrev = "";
        if (!string.IsNullOrWhiteSpace(facultadId) && catalogos.Facultades.TryGetValue(facultadId, out var fac))
        {
            facultadNombre = fac.Nombre;
            facultadAbrev = fac.Abreviatura;
        }
        if (string.IsNullOrWhiteSpace(facultadNombre) && catalogos.FacultadesPat.TryGetValue(escuelaId, out var patFac))
            facultadNombre = patFac;
        if (string.IsNullOrWhiteSpace(facultadNombre))
            facultadNombre = "Facultad correspondiente";

        return new InfoEscuela(escuelaNombre, escuelaAbrev, facultadId, facultadNombre, facultadAbrev);
    }

    private async Task<string> GenerarCodigoUnico(CancellationToken ct)
    {
        for (var intento = 0; intento < 8; intento++)
        {
            var chars = new char[12];
            var bytes = RandomNumberGenerator.GetBytes(12);
            for (var i = 0; i < chars.Length; i++) chars[i] = AlfabetoCodigo[bytes[i] % AlfabetoCodigo.Length];
            var candidato = $"UNAS-{new string(chars, 0, 4)}-{new string(chars, 4, 4)}-{new string(chars, 8, 4)}";
            if (!await db.ConstanciasTutoria.AnyAsync(c => c.CodigoVerificacion == candidato, ct))
                return candidato;
        }
        throw new InvalidOperationException("No se pudo generar un código de verificación único.");
    }

    private static string NombrePersona(PersonaEntity p)
    {
        var nombres = JsonDatos.Texto(p.DatosJson, "nombres").Trim();
        var apellidos = JsonDatos.Texto(p.DatosJson, "apellidos").Trim();
        return $"{nombres} {apellidos}".Trim();
    }

    private static string ResolverTratamiento(PersonaEntity p)
    {
        var grado = JsonDatos.Texto(p.DatosJson, "grado").Trim();
        if (grado.Length > 0) return grado;
        return "el/la Docente";
    }

    private static string SugerirActividades(int individuales, int grupales, string textoBase) =>
        (individuales > 0, grupales > 0) switch
        {
            (true, true) => textoBase,
            (true, false) => "Actividades de tutoría individual",
            (false, true) => "Actividades de tutoría grupal",
            _ => textoBase,
        };

    private static int OrdenEstado(string estado) => estado switch
    {
        "elegible" => 0,
        "pendiente-validacion" => 1,
        "emitida" => 2,
        "observado" => 3,
        "en-borrador" => 4,
        _ => 5,
    };

    private static string Limpiar(string? texto) => (texto ?? "").Trim();

    private static PlantillaConstanciaDto ToPlantillaDto(PlantillaConstanciaEntity e, bool heredada) => new(
        e.Ambito,
        e.Decenio,
        e.NombreAnio,
        e.Resolucion,
        e.CiudadEmision,
        e.CargoSuscribe,
        e.TextoActividadesBase,
        e.LogoDerechoUrl,
        JsonDatos.Leer<FirmanteConstanciaDto[]>(e.FirmantesJson),
        e.Version,
        JsonDatos.Fecha(e.Actualizado),
        heredada);

    private static ConstanciaDto ToDto(ConstanciaTutoriaEntity e) => new(
        e.Id,
        e.CodigoVerificacion,
        e.NumeroConstancia,
        e.Correlativo,
        e.Anio,
        e.SemestreId,
        e.EscuelaId,
        e.FacultadId,
        e.TutorId,
        e.InformeId,
        e.NumeroOficio,
        e.ActividadesAcreditadas,
        e.TratamientoDocente,
        e.Estado,
        e.MotivoAnulacion,
        e.FechaEmision,
        e.EmitidoPor,
        e.AnuladoPor,
        e.AnuladoEn is { } anulado ? JsonDatos.Fecha(anulado) : null,
        e.Version,
        JsonDatos.Leer<ConstanciaInstantaneaDto>(e.InstantaneaJson));
}
