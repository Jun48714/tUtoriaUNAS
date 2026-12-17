using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using TutoriaUNAS.Api.Data;
using TutoriaUNAS.Api.Domain;
using TutoriaUNAS.Api.DTOs;
using TutoriaUNAS.Api.Entities;

namespace TutoriaUNAS.Api.Services;

/// <summary>
/// Plan de Acción Tutorial anual de una escuela. Se arma solo con los datos vigentes (tutores, asignaciones,
/// padrón y plan de actividades); la Comisión ajusta los textos y cada tutor registra su DNI y horario de atención.
/// </summary>
public sealed partial class PlanAccionService(TutoriaDbContext db, ITutoriaContext context) : IPlanAccionService
{
    private static readonly TimeSpan HoraLima = TimeSpan.FromHours(-5);
    private static readonly CultureInfo Peru = CultureInfo.GetCultureInfo("es-PE");
    private const int MaxTexto = 8000;

    /// <summary>El plan del año siguiente se elabora en el segundo semestre (cuadro 02: noviembre), por eso desde octubre rige el siguiente.</summary>
    public static int AnioVigente(DateTimeOffset ahora)
    {
        var lima = ahora.ToOffset(HoraLima);
        return lima.Month >= 10 ? lima.Year + 1 : lima.Year;
    }

    public async Task<PlanAccionDto> Plan(int? anio, CancellationToken ct)
    {
        var actor = await ActorComision(ct);
        return await Armar(actor.EscuelaId, ResolverAnio(anio), ct);
    }

    public async Task<PlanAccionDto> GuardarTextos(int? anio, GuardarTextosPatDto input, CancellationToken ct)
    {
        var actor = await ActorComision(ct);
        var anioPlan = ResolverAnio(anio);
        TutoriaError.Exigir(input.Textos is { Count: > 0 }, "No hay textos para guardar.");
        foreach (var (clave, texto) in input.Textos)
        {
            TutoriaError.Exigir(PlantillaPlanAccion.Editables.Contains(clave), "Una de las secciones no se puede editar.");
            TutoriaError.Exigir(texto is not null && texto.Length <= MaxTexto, $"Cada sección admite hasta {MaxTexto} caracteres.");
            TutoriaError.Exigir(clave is not (PlantillaPlanAccion.Unidad or PlantillaPlanAccion.Facultad) || texto!.Length <= 200, "El nombre de la unidad y de la facultad admite hasta 200 caracteres.");
        }
        await using var tx = await context.Transaccion(actor, ct);
        var plan = await db.PlanesAccionTutorial.SingleOrDefaultAsync(p => p.EscuelaId == actor.EscuelaId && p.Anio == anioPlan, ct);
        TutoriaContext.Version(input.Version, plan?.Version ?? 0);
        if (plan is null)
        {
            plan = new PlanAccionTutorialEntity { EscuelaId = actor.EscuelaId, Anio = anioPlan, Version = 0 };
            db.PlanesAccionTutorial.Add(plan);
        }
        var textos = JsonDatos.Leer<Dictionary<string, string>>(plan.TextosJson);
        var unidadBase = await UnidadBase(actor.EscuelaId, ct);
        string UnidadActual() => textos.TryGetValue(PlantillaPlanAccion.Unidad, out var propia) && propia.Length > 0 ? propia : unidadBase;
        var unidadAnterior = UnidadActual();
        foreach (var (clave, valor) in input.Textos) textos[clave] = valor.Trim();
        var unidad = UnidadActual();
        // Lo que coincide con la plantilla (con el nombre nuevo o el anterior de la unidad) no se guarda:
        // así sigue la plantilla institucional y toma el nombre vigente de la unidad.
        foreach (var seccion in PlantillaPlanAccion.Secciones)
        {
            if (textos.TryGetValue(seccion.Clave, out var texto) &&
                (texto.Length == 0 ||
                 Normalizar(texto) == Normalizar(PlantillaPlanAccion.Aplicar(seccion.TextoBase, unidad, anioPlan)) ||
                 Normalizar(texto) == Normalizar(PlantillaPlanAccion.Aplicar(seccion.TextoBase, unidadAnterior, anioPlan))))
                textos.Remove(seccion.Clave);
        }
        if (textos.TryGetValue(PlantillaPlanAccion.Unidad, out var nombre) && (nombre.Length == 0 || nombre == unidadBase))
            textos.Remove(PlantillaPlanAccion.Unidad);
        if (textos.TryGetValue(PlantillaPlanAccion.Facultad, out var nombreFacultad) &&
            (nombreFacultad.Length == 0 || nombreFacultad == await NombreFacultad(actor.EscuelaId, ct)))
            textos.Remove(PlantillaPlanAccion.Facultad);
        if (textos.TryGetValue(PlantillaPlanAccion.Riesgo, out var relacion) &&
            (relacion.Length == 0 || Normalizar(relacion) == Normalizar(PlantillaPlanAccion.RiesgoBase)))
            textos.Remove(PlantillaPlanAccion.Riesgo);
        plan.TextosJson = JsonDatos.Serializar(textos);
        plan.Actualizado = context.Ahora;
        plan.ActualizadoPor = actor.Usuario.Id;
        plan.Version++;
        context.Auditar(actor, "pat.textos", RecursoPlan(actor.EscuelaId, anioPlan), plan.Version);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return await Armar(actor.EscuelaId, anioPlan, ct);
    }

    /// <summary>
    /// La Comisión mueve las X de las actividades del plan. Los meses editados se guardan junto a los textos
    /// (clave "meses.{clave}"); los que coinciden con la plantilla o con las fechas de la actividad no se guardan,
    /// así esa actividad sigue el criterio general.
    /// </summary>
    public async Task<PlanAccionDto> GuardarMeses(int? anio, GuardarMesesPatDto input, CancellationToken ct)
    {
        var actor = await ActorComision(ct);
        var anioPlan = ResolverAnio(anio);
        TutoriaError.Exigir(input.Meses is { Count: > 0 }, "No hay meses para guardar.");
        var plantilla = PlantillaPlanAccion.ActividadesInstitucionales(anioPlan);
        var prefijo = anioPlan.ToString(CultureInfo.InvariantCulture) + "-";
        var propias = await db.ActividadesPlan.AsNoTracking()
            .Where(a => a.EscuelaId == actor.EscuelaId && a.Alcance == "escuela" && a.FechaInicio.StartsWith(prefijo))
            .ToDictionaryAsync(a => ClaveActividad(a.Id), a => a, StringComparer.Ordinal, ct);
        var cambios = new Dictionary<string, int[]>(StringComparer.Ordinal);
        foreach (var (clave, meses) in input.Meses)
        {
            int[] ordenados = meses is null ? [] : [.. meses.Distinct().Order()];
            TutoriaError.Exigir(ordenados.Length > 0, "Cada actividad necesita al menos un mes marcado.");
            if (ClaveInstitucional(clave, plantilla.Length) is { } i)
            {
                var semestre = plantilla[i].Semestre;
                TutoriaError.Exigir(MesesDelSemestre(ordenados, semestre), MensajeDelSemestre(semestre));
                cambios[clave] = ordenados;
                continue;
            }
            TutoriaError.Exigir(propias.TryGetValue(clave, out var actividad), "Una de las actividades no se puede editar.");
            var semestrePropio = PlantillaPlanAccion.SemestreDeMes(Mes(actividad!.FechaInicio) ?? 3);
            TutoriaError.Exigir(MesesDelSemestre(ordenados, semestrePropio),
                $"«{actividad.Actividad}» es del semestre {(semestrePropio == 1 ? "I" : "II")}: " +
                (semestrePropio == 1 ? "sus meses van de marzo a julio." : "sus meses van de agosto a diciembre.") +
                " Para cambiarla de semestre, ajusta sus fechas en «Plan e informe de tutoría».");
            cambios[clave] = ordenados;
        }
        await using var tx = await context.Transaccion(actor, ct);
        var plan = await db.PlanesAccionTutorial.SingleOrDefaultAsync(p => p.EscuelaId == actor.EscuelaId && p.Anio == anioPlan, ct);
        TutoriaContext.Version(input.Version, plan?.Version ?? 0);
        if (plan is null)
        {
            plan = new PlanAccionTutorialEntity { EscuelaId = actor.EscuelaId, Anio = anioPlan, Version = 0 };
            db.PlanesAccionTutorial.Add(plan);
        }
        var textos = JsonDatos.Leer<Dictionary<string, string>>(plan.TextosJson);
        foreach (var (clave, ordenados) in cambios)
        {
            var originales = propias.TryGetValue(clave, out var propia)
                ? MesesDeFechas(propia.FechaInicio, propia.FechaFin, prefijo)
                : plantilla[ClaveInstitucional(clave, plantilla.Length)!.Value].Meses;
            if (ordenados.SequenceEqual(originales)) textos.Remove(PrefijoMeses + clave);
            else textos[PrefijoMeses + clave] = string.Join(',', ordenados);
        }
        plan.TextosJson = JsonDatos.Serializar(textos);
        plan.Actualizado = context.Ahora;
        plan.ActualizadoPor = actor.Usuario.Id;
        plan.Version++;
        context.Auditar(actor, "pat.meses", RecursoPlan(actor.EscuelaId, anioPlan), plan.Version);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return await Armar(actor.EscuelaId, anioPlan, ct);
    }

    private const string PrefijoMeses = "meses.";

    private static int? ClaveInstitucional(string clave, int total) =>
        clave.Length > 1 && clave[0] == 'i' && int.TryParse(clave.AsSpan(1), NumberStyles.None, CultureInfo.InvariantCulture, out var i) && i < total ? i : null;

    private static string ClaveActividad(string id) => "act-" + id;

    private static bool MesesDelSemestre(int[] meses, int semestre) =>
        meses.Length > 0 && meses.All(m => m is >= 3 and <= 12 && PlantillaPlanAccion.SemestreDeMes(m) == semestre);

    private static string MensajeDelSemestre(int semestre) =>
        semestre == 1
            ? "Las actividades del semestre I solo pueden ir de marzo a julio."
            : "Las actividades del semestre II solo pueden ir de agosto a diciembre.";

    /// <summary>Meses que marca una actividad propia según sus fechas, recortados a su semestre.</summary>
    private static int[] MesesDeFechas(string inicioFecha, string finFecha, string prefijo)
    {
        var inicio = Mes(inicioFecha) ?? 3;
        var semestre = PlantillaPlanAccion.SemestreDeMes(inicio);
        var fin = Math.Max(inicio, Mes(finFecha) is { } f && finFecha.StartsWith(prefijo, StringComparison.Ordinal) ? f : inicio);
        return [.. Enumerable.Range(inicio, fin - inicio + 1).Where(m => PlantillaPlanAccion.SemestreDeMes(m) == semestre)];
    }

    /// <summary>Lee los meses guardados; descarta valores fuera de rango o repetidos.</summary>
    private static int[] MesesGuardados(string texto) =>
        [.. texto.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(t => int.TryParse(t, NumberStyles.None, CultureInfo.InvariantCulture, out var m) ? m : 0)
            .Where(m => m is >= 3 and <= 12).Distinct().Order()];

    private static int[] MesesElegidos(Dictionary<string, string> textos, string clave, int[] porDefecto, int semestre)
    {
        if (!textos.TryGetValue(PrefijoMeses + clave, out var guardados)) return porDefecto;
        var meses = MesesGuardados(guardados).Where(m => PlantillaPlanAccion.SemestreDeMes(m) == semestre).ToArray();
        return meses.Length > 0 ? meses : porDefecto;
    }

    public async Task<AportePatDto> MiAporte(int? anio, CancellationToken ct)
    {
        var actor = await ActorTutor(ct);
        return await Aporte(actor, ResolverAnio(anio), ct);
    }

    public async Task<AportePatDto> GuardarAporte(int? anio, GuardarAportePatDto input, CancellationToken ct)
    {
        var actor = await ActorTutor(ct);
        var anioPlan = ResolverAnio(anio);
        var dni = (input.Dni ?? "").Trim();
        var lugar = (input.Lugar ?? "").Trim();
        var errores = new Dictionary<string, string[]>();
        if (!DniValido().IsMatch(dni)) errores["dni"] = ["El DNI debe tener 8 dígitos."];
        if (input.HorasSemanales is < 1 or > 20) errores["horasSemanales"] = ["Indica entre 1 y 20 horas semanales."];
        if (!PlantillaPlanAccion.Dias.Contains(input.Dia)) errores["dia"] = ["Elige un día de lunes a sábado."];
        if (!HoraValida(input.HoraInicio) || !HoraValida(input.HoraFin) || string.CompareOrdinal(input.HoraInicio, input.HoraFin) >= 0)
            errores["horaFin"] = ["La hora de fin debe ser posterior a la de inicio."];
        if (lugar.Length is < 3 or > 200) errores["lugar"] = ["Indica el lugar de atención (oficina, aula o enlace)."];
        if (errores.Count > 0) throw new TutoriaError(400, "Revisa los datos marcados.", errores);

        await using var tx = await context.Transaccion(actor, ct, "pat-" + actor.Id);
        var aporte = await db.AportesPlanTutor.SingleOrDefaultAsync(a => a.TutorId == actor.Id && a.Anio == anioPlan, ct);
        TutoriaContext.Version(input.Version, aporte?.Version ?? 0);
        if (aporte is null)
        {
            aporte = new AportePlanTutorEntity { TutorId = actor.Id, Anio = anioPlan, Version = 0 };
            db.AportesPlanTutor.Add(aporte);
        }
        aporte.Dni = dni;
        aporte.HorasSemanales = input.HorasSemanales;
        aporte.Dia = input.Dia;
        aporte.HoraInicio = input.HoraInicio;
        aporte.HoraFin = input.HoraFin;
        aporte.Lugar = lugar;
        aporte.Actualizado = context.Ahora;
        aporte.Version++;
        context.Auditar(actor, "pat.aporte", $"PAT-APORTE-{actor.Id}-{anioPlan}", aporte.Version);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return await Aporte(actor, anioPlan, ct);
    }

    public async Task<AvisoPatDto[]> Avisos(CancellationToken ct)
    {
        var actor = await context.Actor(ct);
        if (actor.Rol != "tutor") return [];
        var anio = AnioVigente(context.Ahora);
        var avisos = new List<AvisoPatDto>();
        var semestre = await SemestreActivo(actor.EscuelaId, ct);
        var tieneTutorados = await db.Asignaciones.AnyAsync(a => a.TutorId == actor.Id && a.EscuelaId == actor.EscuelaId && a.SemestreId == semestre && a.Activa, ct);
        var faltaAporte = (tieneTutorados || actor.CoordinadorEscuela) &&
            !await db.AportesPlanTutor.AnyAsync(a => a.TutorId == actor.Id && a.Anio == anio, ct);
        var prefijo = anio.ToString(CultureInfo.InvariantCulture) + "-";
        var faltanActividades = tieneTutorados && !await db.ActividadesPlan.AnyAsync(a => a.EscuelaId == actor.EscuelaId &&
            a.Alcance == "tutorados" && a.ResponsableId == actor.Id && a.FechaInicio.StartsWith(prefijo), ct);
        if (faltaAporte || faltanActividades)
        {
            List<PendientePatDto> pendientes = faltaAporte
                ? [
                    new("dni", "DNI", "", "tutor", false, 0, 1),
                    new("horario", "Horario de atención", "", "tutor", false, 0, 1),
                    new("lugar", "Lugar de atención", "", "tutor", false, 0, 1),
                ]
                : [];
            if (tieneTutorados)
                pendientes.Add(new("actividades", "Actividades con tus tutorados",
                    faltanActividades ? $"Aún no programas actividades con tus tutorados para {anio}." : "Ya programaste actividades con tus tutorados.",
                    "tutor", !faltanActividades, faltanActividades ? 0 : 1, 1));
            avisos.Add(new($"pat-aporte-{anio}", anio,
                faltaAporte ? $"Plan de Acción Tutorial {anio}: completa tus datos" : $"Plan de Acción Tutorial {anio}: programa tus actividades",
                faltaAporte ? "Registra tu DNI, tu horario de atención y las actividades con tus tutorados." : "Programa las actividades con tus tutorados.",
                "/tutor/plan-accion", [.. pendientes], faltaAporte ? await Aporte(actor, anio, ct) : null,
                tieneTutorados ? "tutorados" : null));
        }
        if (actor.CoordinadorEscuela)
        {
            var plan = await Armar(actor.EscuelaId, anio, ct);
            var propios = plan.Pendientes.Where(p => p.Responsable is "comision" or "tutores").ToArray();
            if (propios.Any(p => !p.Completo))
                avisos.Add(new($"pat-plan-{actor.EscuelaId}-{anio}", anio, $"Plan de Acción Tutorial {anio} pendiente",
                    plan.Unidad,
                    "/tutor/plan-accion", propios, null, "escuela"));
        }
        return [.. avisos];
    }

    public async Task<ArchivoDto> Word(int? anio, CancellationToken ct)
    {
        var actor = await ActorComision(ct);
        var plan = await Armar(actor.EscuelaId, ResolverAnio(anio), ct);
        var contenido = PlanAccionWord.Generar(plan);
        // El documento lleva datos del padrón: cada descarga queda registrada.
        context.Auditar(actor, "pat.word", RecursoPlan(plan.EscuelaId, plan.Anio), plan.Version);
        await db.SaveChangesAsync(ct);
        var sigla = plan.EscuelaId.StartsWith("E-", StringComparison.Ordinal) ? plan.EscuelaId[2..] : plan.EscuelaId;
        return new ArchivoDto($"PAT_{plan.Anio}_{sigla}.docx",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document", contenido);
    }

    private async Task<ActorTutoria> ActorComision(CancellationToken ct)
    {
        var actor = await context.Actor(ct);
        TutoriaError.Exigir(actor.CoordinadorEscuela || actor.AdminInstitucional,
            "El Plan de Acción Tutorial lo elabora la Comisión de Tutoría de la escuela.", 403);
        actor.ExigirEscuelaParaGestion();
        return actor;
    }

    private async Task<ActorTutoria> ActorTutor(CancellationToken ct)
    {
        var actor = await context.Actor(ct);
        TutoriaError.Exigir(actor.Rol == "tutor", "Solo el docente tutor registra su horario de atención.", 403);
        return actor;
    }

    private int ResolverAnio(int? anio)
    {
        var vigente = AnioVigente(context.Ahora);
        var elegido = anio ?? vigente;
        TutoriaError.Exigir(elegido == vigente || elegido == vigente - 1, $"Solo están disponibles los planes {vigente - 1} y {vigente}.");
        return elegido;
    }

    private static string RecursoPlan(string escuela, int anio) => $"PAT-{escuela}-{anio}";

    private async Task<string?> SemestreActivo(string escuela, CancellationToken ct) =>
        await db.Periodos.AsNoTracking().Where(p => p.EscuelaId == escuela && p.Activo).Select(p => p.SemestreId).FirstOrDefaultAsync(ct);

    private async Task<AportePatDto> Aporte(ActorTutoria actor, int anio, CancellationToken ct)
    {
        var aporte = await db.AportesPlanTutor.AsNoTracking().SingleOrDefaultAsync(a => a.TutorId == actor.Id && a.Anio == anio, ct);
        var semestre = await SemestreActivo(actor.EscuelaId, ct);
        var ids = await db.Asignaciones.AsNoTracking()
            .Where(a => a.TutorId == actor.Id && a.EscuelaId == actor.EscuelaId && a.SemestreId == semestre && a.Activa)
            .Select(a => a.EstudianteId).ToArrayAsync(ct);
        var estudiantes = await db.Personas.AsNoTracking().Where(p => ids.Contains(p.Id)).ToArrayAsync(ct);
        var nombreTutor = NombreDocente(actor.Persona);
        var tutorados = estudiantes.Select(e => Tutorado(e, nombreTutor)).OrderBy(t => t.Codigo, StringComparer.Ordinal).ToArray();
        var plan = await db.PlanesAccionTutorial.AsNoTracking().SingleOrDefaultAsync(p => p.EscuelaId == actor.EscuelaId && p.Anio == anio, ct);
        var unidad = UnidadDe(plan, await UnidadBase(actor.EscuelaId, ct));
        return new AportePatDto(anio, unidad, aporte?.Dni, aporte?.HorasSemanales, aporte?.Dia, aporte?.HoraInicio, aporte?.HoraFin,
            aporte?.Lugar, aporte?.Version ?? 0, tutorados);
    }

    private async Task<PlanAccionDto> Armar(string escuela, int anio, CancellationToken ct)
    {
        var plan = await db.PlanesAccionTutorial.AsNoTracking().SingleOrDefaultAsync(p => p.EscuelaId == escuela && p.Anio == anio, ct);
        var textos = plan is null ? new Dictionary<string, string>() : JsonDatos.Leer<Dictionary<string, string>>(plan.TextosJson);
        var unidad = UnidadDe(plan, await UnidadBase(escuela, ct));
        var facultad = textos.TryGetValue(PlantillaPlanAccion.Facultad, out var propiaFacultad) && propiaFacultad.Length > 0
            ? propiaFacultad : await NombreFacultad(escuela, ct);
        var riesgoEditado = textos.TryGetValue(PlantillaPlanAccion.Riesgo, out var propioRiesgo) && propioRiesgo.Length > 0;
        var secciones = PlantillaPlanAccion.Secciones.Select(s => new SeccionPatDto(s.Clave, s.Titulo,
            PlantillaPlanAccion.Aplicar(textos.GetValueOrDefault(s.Clave) ?? s.TextoBase, unidad, anio), textos.ContainsKey(s.Clave))).ToArray();

        var semestre = await SemestreActivo(escuela, ct);
        var asignaciones = await db.Asignaciones.AsNoTracking()
            .Where(a => a.EscuelaId == escuela && a.SemestreId == semestre && a.Activa).ToArrayAsync(ct);
        var aportes = await (from a in db.AportesPlanTutor.AsNoTracking()
                             join p in db.Personas.AsNoTracking() on a.TutorId equals p.Id
                             where a.Anio == anio && p.EscuelaId == escuela
                             select a).ToArrayAsync(ct);
        var aportePorTutor = aportes.ToDictionary(a => a.TutorId, StringComparer.Ordinal);
        var idsTutores = asignaciones.Select(a => a.TutorId).Concat(aportes.Select(a => a.TutorId)).Distinct().ToArray();
        var tutores = await db.Personas.AsNoTracking().Where(p => idsTutores.Contains(p.Id)).ToDictionaryAsync(p => p.Id, ct);
        var tutorDe = asignaciones.GroupBy(a => a.EstudianteId).ToDictionary(g => g.Key, g => g.First().TutorId, StringComparer.Ordinal);
        var tutoradosPorTutor = asignaciones.GroupBy(a => a.TutorId).ToDictionary(g => g.Key, g => g.Count(), StringComparer.Ordinal);

        var filasTutores = tutores.Values.Select(t =>
        {
            aportePorTutor.TryGetValue(t.Id, out var a);
            return new TutorPatDto(t.Id, NombreDocente(t).ToUpper(Peru), JsonDatos.Texto(t.DatosJson, "correo"), a?.Dni, a?.HorasSemanales, a?.Dia,
                a is null ? null : $"{a.HoraInicio} – {a.HoraFin}", a?.Lugar, tutoradosPorTutor.GetValueOrDefault(t.Id), a is not null);
        }).OrderBy(t => t.Nombre, StringComparer.Create(Peru, false)).ToArray();

        var estudiantes = await db.Personas.AsNoTracking()
            .Where(p => p.Tipo == "estudiante" && p.Activa && p.EscuelaId == escuela).ToArrayAsync(ct);
        string? NombreTutorDe(string estudianteId) =>
            tutorDe.TryGetValue(estudianteId, out var id) && tutores.TryGetValue(id, out var t) ? NombreDocente(t).ToUpper(Peru) : null;
        var conAnio = estudiantes.Select(e => (Fila: Tutorado(e, NombreTutorDe(e.Id)), Anio: AnioIngreso(e))).ToArray();
        var grupos = AgruparPorIngreso(conAnio, anio);
        var ingresantes = conAnio.Where(e => e.Anio >= anio).ToArray();
        var docentesIngresantes = ingresantes.Select(e => e.Fila.Tutor).OfType<string>().Distinct().ToArray();
        var textoIngresantes = $"Los alumnos ingresantes {anio} de la {unidad} estarán a cargo de: " +
            (docentesIngresantes.Length > 0 ? string.Join("; ", docentesIngresantes) + "." : "docente por designar por la Comisión de Tutoría.");

        var actividades = await Actividades(escuela, anio, textos, ct);
        var completos = filasTutores.Count(t => t.Completo);
        var asignados = estudiantes.Count(e => tutorDe.ContainsKey(e.Id));
        var deEscuela = actividades.Count(a => a.Origen == "escuela");
        PendientePatDto[] pendientes =
        [
            new("textos", "Textos revisados",
                plan is null ? "La Comisión aún no revisa los textos." : "Textos revisados.", "comision",
                plan is not null, plan is null ? 0 : 1, 1),
            new("actividades", "Actividades de la escuela",
                deEscuela == 0 ? $"La escuela aún no programa actividades propias para {anio}." : deEscuela == 1 ? "1 actividad propia programada." : $"{deEscuela} actividades propias programadas.",
                "comision", deEscuela > 0, Math.Min(deEscuela, 1), 1),
            new("horarios", "Horario de los tutores",
                completos == filasTutores.Length ? "Todos los tutores registraron su horario." : filasTutores.Length - completos == 1 ? "1 tutor sin horario de atención." : $"{filasTutores.Length - completos} tutores sin horario de atención.",
                "tutores", filasTutores.Length > 0 && completos == filasTutores.Length, completos, filasTutores.Length),
            new("asignaciones", "Estudiantes con docente tutor",
                asignados == estudiantes.Length ? "Todos los estudiantes tienen tutor." : estudiantes.Length - asignados == 1 ? "1 estudiante sin tutor asignado." : $"{estudiantes.Length - asignados} estudiantes sin tutor asignado.",
                "coordinacion", asignados == estudiantes.Length, asignados, estudiantes.Length),
        ];

        return new PlanAccionDto(escuela, unidad, facultad, anio, plan?.Version ?? 0, plan is null ? null : plan.Actualizado.ToString("O"),
            secciones, actividades, filasTutores, grupos, textoIngresantes,
            riesgoEditado ? propioRiesgo! : PlantillaPlanAccion.RiesgoBase, riesgoEditado, pendientes, true);
    }

    private async Task<ActividadPatDto[]> Actividades(string escuela, int anio, Dictionary<string, string> textos, CancellationToken ct)
    {
        var institucionales = PlantillaPlanAccion.ActividadesInstitucionales(anio)
            .Select((a, i) => new ActividadPatDto(a.Semestre == 1 ? "I" : "II", a.Actividad, a.Responsable, "",
                MesesElegidos(textos, $"i{i}", a.Meses, a.Semestre), "institucional", $"i{i}"));
        var prefijo = anio.ToString(CultureInfo.InvariantCulture) + "-";
        // Entran las de toda la escuela y las de cada tutor con sus tutorados; estas siguen sus fechas (la Comisión no las mueve).
        var propias = await db.ActividadesPlan.AsNoTracking()
            .Where(a => a.EscuelaId == escuela && a.FechaInicio.StartsWith(prefijo)).OrderBy(a => a.FechaInicio).ThenBy(a => a.Id).ToArrayAsync(ct);
        var responsables = await db.Personas.AsNoTracking().Where(p => propias.Select(a => a.ResponsableId).Contains(p.Id)).ToDictionaryAsync(p => p.Id, ct);
        ActividadPatDto Fila(ActividadPlanEntity a)
        {
            var semestre = PlantillaPlanAccion.SemestreDeMes(Mes(a.FechaInicio) ?? 3);
            var deFechas = MesesDeFechas(a.FechaInicio, a.FechaFin, prefijo);
            var deEscuela = a.Alcance == "escuela";
            var meses = deEscuela ? MesesElegidos(textos, ClaveActividad(a.Id), deFechas, semestre) : deFechas;
            var responsable = responsables.TryGetValue(a.ResponsableId, out var p) ? NombreDocente(p) : "Comisión Permanente de Tutoría";
            return new ActividadPatDto(semestre == 1 ? "I" : "II", a.Actividad, deEscuela ? responsable : $"Docente tutor: {responsable}",
                a.Meta, meses, deEscuela ? "escuela" : "tutor", ClaveActividad(a.Id));
        }
        return [.. institucionales, .. propias.Where(a => a.Alcance == "escuela").Select(Fila), .. propias.Where(a => a.Alcance != "escuela").Select(Fila)];
    }

    private static int? Mes(string fecha) =>
        DateOnly.TryParseExact(fecha, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? d.Month : null;

    /// <summary>Como en los planes 2026: un grupo para los ingresos de hace seis años o más y uno por año reciente.</summary>
    public static GrupoTutoradosPatDto[] AgruparPorIngreso((TutoradoPatDto Fila, int? Anio)[] estudiantes, int anio)
    {
        var corte = anio - 6;
        static TutoradoPatDto[] Ordenar(IEnumerable<(TutoradoPatDto Fila, int? Anio)> filas) =>
            filas.Select(f => f.Fila).OrderBy(f => f.Codigo, StringComparer.Ordinal).ToArray();
        var grupos = new List<GrupoTutoradosPatDto>();
        var antiguos = estudiantes.Where(e => e.Anio <= corte).ToArray();
        if (antiguos.Length > 0)
        {
            var desde = antiguos.Min(e => e.Anio)!.Value;
            grupos.Add(new(desde == corte ? $"Alumnos activos del año {corte}" : $"Alumnos activos del año {desde} a {corte}", Ordenar(antiguos)));
        }
        for (var a = corte + 1; a < anio; a++)
        {
            var delAnio = estudiantes.Where(e => e.Anio == a).ToArray();
            if (delAnio.Length > 0) grupos.Add(new($"Alumnos activos del año {a}", Ordenar(delAnio)));
        }
        var ingresantes = estudiantes.Where(e => e.Anio >= anio).ToArray();
        if (ingresantes.Length > 0) grupos.Add(new($"Primer año (ingresantes {anio})", Ordenar(ingresantes)));
        var sinAnio = estudiantes.Where(e => e.Anio is null).ToArray();
        if (sinAnio.Length > 0) grupos.Add(new("Alumnos activos sin año de ingreso registrado", Ordenar(sinAnio)));
        return [.. grupos];
    }

    /// <summary>Código UNAS "00AAAA…" (padrón) o "AAAA…" (semilla); si no, la fecha de ingreso de la ficha.</summary>
    public static int? AnioIngreso(string codigo, string? ingreso)
    {
        static int? Valido(string texto) =>
            int.TryParse(texto, NumberStyles.None, CultureInfo.InvariantCulture, out var a) && a is >= 1980 and <= 2100 ? a : null;
        if (codigo.Length == 10 && codigo.StartsWith("00", StringComparison.Ordinal) && Valido(codigo[2..6]) is { } padron) return padron;
        if (codigo.Length >= 4 && Valido(codigo[..4]) is { } semilla) return semilla;
        return ingreso is { Length: >= 4 } ? Valido(ingreso[..4]) : null;
    }

    private static int? AnioIngreso(PersonaEntity e) =>
        AnioIngreso(JsonDatos.Texto(e.DatosJson, "codigo"), JsonDatos.Texto(e.DatosJson, "ingreso"));

    private static TutoradoPatDto Tutorado(PersonaEntity e, string? tutor)
    {
        var datos = JsonDatos.Elemento(e.DatosJson);
        // El padrón guarda los créditos como decimal (p. ej. 192.0).
        int? tca = datos.TryGetProperty("creditosAprobados", out var c) && c.ValueKind == JsonValueKind.Number && c.TryGetDouble(out var n)
            ? (int)Math.Round(n) : null;
        var nombre = $"{JsonDatos.Texto(e.DatosJson, "apellidos")}, {JsonDatos.Texto(e.DatosJson, "nombres")}".ToUpper(Peru);
        return new TutoradoPatDto(JsonDatos.Texto(e.DatosJson, "codigo"), nombre, tca, tutor);
    }

    private static string NombreDocente(PersonaEntity p) =>
        $"{JsonDatos.Texto(p.DatosJson, "apellidos")} {JsonDatos.Texto(p.DatosJson, "nombres")}".Trim();

    private static string UnidadDe(PlanAccionTutorialEntity? plan, string unidadBase) =>
        plan is not null && JsonDatos.Leer<Dictionary<string, string>>(plan.TextosJson).TryGetValue(PlantillaPlanAccion.Unidad, out var propia) && propia.Length > 0
            ? propia : unidadBase;

    private async Task<string> UnidadBase(string escuela, CancellationToken ct)
    {
        var datos = await db.Catalogos.AsNoTracking().Where(c => c.Tipo == "escuelas" && c.Id == escuela).Select(c => c.DatosJson).SingleOrDefaultAsync(ct);
        var nombre = datos is null ? escuela : JsonDatos.Texto(datos, "nombre");
        return "Escuela Profesional de " + NombrePropio(nombre);
    }

    private async Task<string> NombreFacultad(string escuela, CancellationToken ct)
    {
        var datos = await db.Catalogos.AsNoTracking().Where(c => c.Tipo == "escuelas" && c.Id == escuela).Select(c => c.DatosJson).SingleOrDefaultAsync(ct);
        var facultadId = datos is null ? "" : JsonDatos.Texto(datos, "facultadId");
        if (facultadId.Length == 0) return "";
        var facultad = await db.Catalogos.AsNoTracking().Where(c => c.Tipo == "facultades" && c.Id == facultadId).Select(c => c.DatosJson).SingleOrDefaultAsync(ct);
        return facultad is null ? "" : JsonDatos.Texto(facultad, "nombre");
    }

    // shortcut: el padrón importado guarda los nombres de escuela en mayúsculas y sin tildes; se corrigen las palabras
    // conocidas. La Comisión puede escribir el nombre exacto de la unidad en el plan.
    private static readonly Dictionary<string, string> Tildes = new(StringComparer.OrdinalIgnoreCase)
    {
        ["ingenieria"] = "Ingeniería", ["informatica"] = "Informática", ["administracion"] = "Administración", ["economia"] = "Economía",
        ["agronomia"] = "Agronomía", ["agronomica"] = "Agronómica", ["conservacion"] = "Conservación", ["mecanica"] = "Mecánica",
        ["electrica"] = "Eléctrica", ["hoteleria"] = "Hotelería", ["ciberseguridad"] = "Ciberseguridad",
    };

    public static string NombrePropio(string nombre)
    {
        if (nombre.Any(char.IsLower)) return nombre;
        var palabras = nombre.ToLower(Peru).Split(' ', StringSplitOptions.RemoveEmptyEntries).Select((p, i) =>
            Tildes.TryGetValue(p, out var corregida) ? corregida
            : i > 0 && p is "de" or "del" or "en" or "y" or "la" or "las" or "los" ? p
            : char.ToUpper(p[0], Peru) + p[1..]);
        return string.Join(' ', palabras);
    }

    private static string Normalizar(string texto) => texto.Replace("\r\n", "\n", StringComparison.Ordinal).Trim();
    private static bool HoraValida(string? hora) =>
        TimeOnly.TryParseExact(hora, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);

    [GeneratedRegex("^[0-9]{8}$")]
    private static partial Regex DniValido();
}
