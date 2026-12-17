using System.IO.Compression;
using System.Net;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TutoriaUNAS.Api.Data;
using TutoriaUNAS.Api.Domain;
using TutoriaUNAS.Api.DTOs;
using TutoriaUNAS.Api.Entities;
using TutoriaUNAS.Api.Services;

namespace TutoriaUNAS.Api.Tests;

public sealed class PlanAccionTests(PostgresFixture fixture) : IClassFixture<PostgresFixture>
{
    private static async Task<T> Ok<T>(HttpResponseMessage response)
    {
        Assert.True(response.IsSuccessStatusCode, $"{response.StatusCode}: {await response.Content.ReadAsStringAsync()}");
        return (await response.Content.ReadFromJsonAsync<T>())!;
    }

    private static async Task<string> LeerEntrada(ZipArchive zip, string ruta)
    {
        using var lector = new StreamReader(zip.GetEntry(ruta)!.Open());
        return await lector.ReadToEndAsync();
    }

    private static readonly object AporteValido = new
    {
        version = 0, dni = "40000421", horasSemanales = 2, dia = "Jueves", horaInicio = "10:00", horaFin = "12:00", lugar = "Oficina de tutoría ficticia",
    };

    [PostgresFact]
    public async Task TutorVeElAvisoHastaRegistrarSuHorarioYLosDatosSeValidan()
    {
        using var tutor = await fixture.Login("DOC-0423", "tutor");
        using var estudiante = await fixture.Login("2023010456", "estudiante");
        var anio = PlanAccionService.AnioVigente(DateTimeOffset.UtcNow);

        var avisos = await Ok<AvisoPatDto[]>(await tutor.GetAsync("/api/plan-accion/avisos"));
        var aviso = Assert.Single(avisos);
        Assert.Equal(anio, aviso.Anio);
        Assert.NotNull(aviso.Aporte);
        Assert.NotEmpty(aviso.Aporte.Tutorados);
        Assert.Empty(await Ok<AvisoPatDto[]>(await estudiante.GetAsync("/api/plan-accion/avisos")));

        var invalido = await tutor.PutAsJsonAsync("/api/plan-accion/mi-aporte", new
        {
            version = 0, dni = "123", horasSemanales = 0, dia = "Domingo", horaInicio = "11:00", horaFin = "10:00", lugar = "x",
        });
        Assert.Equal(HttpStatusCode.BadRequest, invalido.StatusCode);
        var detalle = await invalido.Content.ReadAsStringAsync();
        foreach (var campo in new[] { "dni", "horasSemanales", "dia", "horaFin", "lugar" }) Assert.Contains($"\"{campo}\"", detalle);

        var guardado = await Ok<AportePatDto>(await tutor.PutAsJsonAsync("/api/plan-accion/mi-aporte", AporteValido));
        Assert.Equal(1, guardado.Version);
        Assert.Equal("Jueves", guardado.Dia);
        Assert.Equal(HttpStatusCode.Conflict, (await tutor.PutAsJsonAsync("/api/plan-accion/mi-aporte", AporteValido)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await estudiante.GetAsync("/api/plan-accion/mi-aporte")).StatusCode);

        // Con el horario registrado, el aviso sigue hasta que programe una actividad con sus tutorados del año del plan.
        var soloActividades = Assert.Single(await Ok<AvisoPatDto[]>(await tutor.GetAsync("/api/plan-accion/avisos")));
        Assert.Null(soloActividades.Aporte);
        Assert.Equal("tutorados", soloActividades.Actividades);
        Assert.False(Assert.Single(soloActividades.Pendientes).Completo);
        await Ok<System.Text.Json.JsonElement>(await tutor.PostAsJsonAsync("/api/sistema/plan", Actividad(anio, "DOC-0423", "tutorados")));
        Assert.Empty(await Ok<AvisoPatDto[]>(await tutor.GetAsync("/api/plan-accion/avisos")));
    }

    private static ActividadInput Actividad(int anio, string responsable, string? alcance, string nombre = "Taller ficticio con tutorados") =>
        new(0, "Problemática ficticia", "Objetivo ficticio", nombre, "Meta ficticia", $"{anio}-04-06", $"{anio}-04-30", responsable, "",
            "", 0, "planificada", alcance);

    [PostgresFact]
    public async Task CadaTutorProgramaSusActividadesYElCoordinadorLasDeLaEscuela()
    {
        await using (var scope = fixture.App.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<TutoriaDbContext>();
            await db.Usuarios.Where(u => u.Id == "DOC-0421").ExecuteUpdateAsync(u => u.SetProperty(x => x.CoordinadorEscuela, true));
        }
        using var comun = await fixture.Login("DOC-0422", "tutor");
        using var coordinador = await fixture.Login("DOC-0421", "tutor");
        var anio = PlanAccionService.AnioVigente(DateTimeOffset.UtcNow);
        static async Task<string> Crear(HttpResponseMessage r) =>
            (await Ok<System.Text.Json.JsonElement>(r)).GetProperty("id").GetString()!;

        // El tutor común solo programa con sus tutorados y como responsable él mismo.
        Assert.Equal(HttpStatusCode.Forbidden, (await comun.PostAsJsonAsync("/api/sistema/plan", Actividad(anio, "DOC-0422", "escuela"))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await comun.PostAsJsonAsync("/api/sistema/plan", Actividad(anio, "DOC-0421", "tutorados"))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await comun.PostAsJsonAsync("/api/sistema/plan", Actividad(anio, "DOC-0422", "todos"))).StatusCode);
        var propia = await Crear(await comun.PostAsJsonAsync("/api/sistema/plan", Actividad(anio, "DOC-0422", "tutorados", "Taller ficticio de DOC-0422")));

        // El coordinador de escuela programa las de toda la escuela, pero no toca las de los tutorados de otro docente.
        // Para el cronograma basta el nombre: problemática, objetivo y meta son del informe F01.
        Assert.Equal(HttpStatusCode.BadRequest, (await coordinador.PostAsJsonAsync("/api/sistema/plan",
            Actividad(anio, "DOC-0422", "escuela", " ") with { Problematica = "", Objetivo = "", Meta = "" })).StatusCode);
        var deEscuela = await Crear(await coordinador.PostAsJsonAsync("/api/sistema/plan",
            Actividad(anio, "DOC-0422", "escuela", "Jornada ficticia de la escuela") with { Problematica = "", Objetivo = "", Meta = "" }));
        Assert.Equal(HttpStatusCode.Forbidden, (await coordinador.PutAsJsonAsync("/api/sistema/plan/" + propia,
            Actividad(anio, "DOC-0422", "tutorados", "Editada por otro") with { Version = 1 })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await comun.PutAsJsonAsync("/api/sistema/plan/" + deEscuela,
            Actividad(anio, "DOC-0422", "escuela", "Editada por el tutor") with { Version = 1 })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await comun.DeleteAsync($"/api/sistema/plan/{deEscuela}?version=1")).StatusCode);

        // El plan anual lleva las de la escuela y las de cada tutor con sus tutorados.
        var plan = await Ok<PlanAccionDto>(await coordinador.GetAsync("/api/plan-accion"));
        Assert.Contains(plan.Actividades, a => a.Actividad == "Jornada ficticia de la escuela" && a.Origen == "escuela");
        var delTutor = Assert.Single(plan.Actividades, a => a.Actividad == "Taller ficticio de DOC-0422");
        Assert.Equal("tutor", delTutor.Origen);
        Assert.Equal([4], delTutor.Meses);
        Assert.True(plan.Pendientes.Single(p => p.Id == "actividades").Completo);
        // La Comisión no mueve los meses de la actividad de un tutor: siguen sus fechas.
        Assert.Equal(HttpStatusCode.BadRequest, (await coordinador.PutAsJsonAsync("/api/plan-accion/meses",
            new { version = plan.Version, meses = new Dictionary<string, int[]> { [delTutor.Clave!] = [5] } })).StatusCode);

        // El tutor coordinador ve todas las de su escuela; el tutor, las de la escuela y las suyas.
        static async Task<string?[]> Vistas(HttpClient cliente) =>
            (await Ok<System.Text.Json.JsonElement>(await cliente.GetAsync("/api/tutoria/estado"))).GetProperty("sistema")
                .GetProperty("actividadesPlan").EnumerateArray().Select(a => a.GetProperty("id").GetString()).ToArray();
        Assert.Contains(deEscuela, await Vistas(coordinador));
        Assert.Contains(propia, await Vistas(coordinador));
        Assert.Contains(deEscuela, await Vistas(comun));

        // Límite por año del plan: 3 por tutor y 5 por tutor coordinador; la administración no tiene límite.
        for (var i = 2; i <= GestionSistemaService.LimiteTutor; i++)
            await Crear(await comun.PostAsJsonAsync("/api/sistema/plan", Actividad(anio, "DOC-0422", "tutorados", $"Límite ficticio tutor {i}")));
        var excedeTutor = await comun.PostAsJsonAsync("/api/sistema/plan", Actividad(anio, "DOC-0422", "tutorados", "Límite ficticio tutor extra"));
        Assert.Equal(HttpStatusCode.Conflict, excedeTutor.StatusCode);
        Assert.Contains("máximo por tutor", await excedeTutor.Content.ReadAsStringAsync());
        for (var i = 2; i <= GestionSistemaService.LimiteCoordinador; i++)
            await Crear(await coordinador.PostAsJsonAsync("/api/sistema/plan", Actividad(anio, "DOC-0421", "escuela", $"Límite ficticio escuela {i}")));
        Assert.Equal(HttpStatusCode.Conflict,
            (await coordinador.PostAsJsonAsync("/api/sistema/plan", Actividad(anio, "DOC-0421", "escuela", "Límite ficticio escuela extra"))).StatusCode);
        // Corregir una que ya tiene no cuenta como una nueva.
        await Ok<System.Text.Json.JsonElement>(await coordinador.PutAsJsonAsync("/api/sistema/plan/" + deEscuela,
            Actividad(anio, "DOC-0422", "escuela", "Jornada ficticia de la escuela") with { Version = 1, Meta = "Meta corregida" }));
        using (var admin = await fixture.Login("coordinacion.tutoria", "coordinacion"))
            await Crear(await admin.PostAsJsonAsync("/api/sistema/plan", Actividad(anio, "DOC-0421", "escuela", "Límite ficticio de la administración")));
        await using (var scope = fixture.App.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<TutoriaDbContext>();
            await db.ActividadesPlan.Where(a => a.Actividad.StartsWith("Límite ficticio")).ExecuteDeleteAsync();
        }

        await Ok<System.Text.Json.JsonElement>(await comun.PutAsJsonAsync("/api/sistema/plan/" + propia,
            Actividad(anio, "DOC-0422", "tutorados", "Taller ficticio de DOC-0422") with { Version = 1, Avance = 20, Estado = "en-ejecucion" }));
        Assert.Equal(HttpStatusCode.Conflict, (await comun.DeleteAsync($"/api/sistema/plan/{propia}?version=2")).StatusCode);
        await Ok<System.Text.Json.JsonElement>(await comun.PutAsJsonAsync("/api/sistema/plan/" + propia,
            Actividad(anio, "DOC-0422", "tutorados", "Taller ficticio de DOC-0422") with { Version = 2 }));
        Assert.Equal(HttpStatusCode.NoContent, (await comun.DeleteAsync($"/api/sistema/plan/{propia}?version=3")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await coordinador.DeleteAsync($"/api/sistema/plan/{deEscuela}?version=2")).StatusCode);
    }

    [PostgresFact]
    public async Task ComisionArmaElPlanAjustaTextosYExportaWordSinMarcadores()
    {
        using (var comun = await fixture.Login("DOC-0422", "tutor"))
        {
            Assert.Equal(HttpStatusCode.Forbidden, (await comun.GetAsync("/api/plan-accion")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await comun.GetAsync("/api/plan-accion/word")).StatusCode);
        }
        await using (var scope = fixture.App.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<TutoriaDbContext>();
            await db.Usuarios.Where(u => u.Id == "DOC-0421").ExecuteUpdateAsync(u => u.SetProperty(x => x.CoordinadorEscuela, true));
        }
        using var comision = await fixture.Login("DOC-0421", "tutor");

        var plan = await Ok<PlanAccionDto>(await comision.GetAsync("/api/plan-accion"));
        Assert.Equal(0, plan.Version);
        Assert.Equal(14, plan.Secciones.Length);
        Assert.All(plan.Secciones, s => Assert.DoesNotContain("{unidad}", s.Texto));
        Assert.Contains(plan.Actividades, a => a.Semestre == "I" && a.Meses.SequenceEqual([4, 5, 6, 7]));
        var tutor = Assert.Single(plan.Tutores, t => t.Id == "DOC-0421");
        Assert.False(tutor.Completo);
        Assert.True(tutor.Tutorados > 0);
        Assert.Contains(plan.Tutorados.SelectMany(g => g.Estudiantes), e => e.Tutor is not null);
        Assert.Contains(plan.Pendientes, p => p.Id == "textos" && !p.Completo);
        var faltanHorario = plan.Tutores.Count(t => !t.Completo);
        Assert.Equal(faltanHorario == 1 ? "1 tutor sin horario de atención." : $"{faltanHorario} tutores sin horario de atención.",
            plan.Pendientes.Single(p => p.Id == "horarios").Detalle);

        var avisos = await Ok<AvisoPatDto[]>(await comision.GetAsync("/api/plan-accion/avisos"));
        Assert.Contains(avisos, a => a.Id.StartsWith("pat-plan-", StringComparison.Ordinal) && a.Pendientes.All(p => p.Responsable is "comision" or "tutores"));

        Assert.Equal(HttpStatusCode.BadRequest,
            (await comision.PutAsJsonAsync("/api/plan-accion/textos", new { version = 0, textos = new { horario = "No editable" } })).StatusCode);
        var presentacion = plan.Secciones.Single(s => s.Clave == "presentacion").Texto + "\nPrioridad de la Comisión ficticia.";
        var objetivoSinCambios = plan.Secciones.Single(s => s.Clave == "objetivo").Texto;
        var ajustado = await Ok<PlanAccionDto>(await comision.PutAsJsonAsync("/api/plan-accion/textos",
            new { version = 0, textos = new { presentacion, objetivo = objetivoSinCambios, unidad = "Facultad de Prueba Ficticia" } }));
        Assert.Equal(1, ajustado.Version);
        Assert.Equal("Facultad de Prueba Ficticia", ajustado.Unidad);
        Assert.True(ajustado.Secciones.Single(s => s.Clave == "presentacion").Editada);
        Assert.False(ajustado.Secciones.Single(s => s.Clave == "objetivo").Editada);
        Assert.Contains("Facultad de Prueba Ficticia", ajustado.Secciones.Single(s => s.Clave == "alcance").Texto);
        Assert.Equal(HttpStatusCode.Conflict,
            (await comision.PutAsJsonAsync("/api/plan-accion/textos", new { version = 0, textos = new { presentacion } })).StatusCode);
        var restaurado = await Ok<PlanAccionDto>(await comision.PutAsJsonAsync("/api/plan-accion/textos", new { version = 1, textos = new { presentacion = "" } }));
        Assert.False(restaurado.Secciones.Single(s => s.Clave == "presentacion").Editada);

        // Facultad y relación del art. 33 b: las escribe la Comisión; vacías vuelven al valor base del sistema.
        Assert.False(restaurado.RiesgoEditado);
        Assert.Equal(PlantillaPlanAccion.RiesgoBase, restaurado.Riesgo);
        Assert.Equal(HttpStatusCode.BadRequest, (await comision.PutAsJsonAsync("/api/plan-accion/textos",
            new { version = restaurado.Version, textos = new { facultad = new string('x', 201) } })).StatusCode);
        var vaciado = await Ok<PlanAccionDto>(await comision.PutAsJsonAsync("/api/plan-accion/textos",
            new { version = restaurado.Version, textos = new { facultad = "Facultad de Informática Ficticia", riesgo = "- 2024010499 · Estudiante ficticio" } }));
        Assert.Equal("Facultad de Informática Ficticia", vaciado.Facultad);
        Assert.True(vaciado.RiesgoEditado);
        var devuelto = await Ok<PlanAccionDto>(await comision.PutAsJsonAsync("/api/plan-accion/textos",
            new { version = vaciado.Version, textos = new { facultad = "", riesgo = PlantillaPlanAccion.RiesgoBase } }));
        Assert.NotEqual("Facultad de Informática Ficticia", devuelto.Facultad);
        Assert.False(devuelto.RiesgoEditado);
        restaurado = await Ok<PlanAccionDto>(await comision.PutAsJsonAsync("/api/plan-accion/textos",
            new { version = devuelto.Version, textos = new { riesgo = "- 2024010499 · Estudiante ficticio" } }));
        Assert.Equal("- 2024010499 · Estudiante ficticio", restaurado.Riesgo);

        var tutorias = restaurado.Actividades.Single(a => a.Actividad == "Tutorías grupales e individuales" && a.Semestre == "I");
        Assert.Equal(HttpStatusCode.BadRequest,
            (await comision.PutAsJsonAsync("/api/plan-accion/meses", new { version = restaurado.Version, meses = new Dictionary<string, int[]> { [tutorias.Clave!] = [9] } })).StatusCode);
        var conMeses = await Ok<PlanAccionDto>(await comision.PutAsJsonAsync("/api/plan-accion/meses",
            new { version = restaurado.Version, meses = new Dictionary<string, int[]> { [tutorias.Clave!] = [5, 4] } }));
        Assert.Equal([4, 5], conMeses.Actividades.Single(a => a.Clave == tutorias.Clave).Meses);
        var sinEditar = await Ok<PlanAccionDto>(await comision.PutAsJsonAsync("/api/plan-accion/meses",
            new { version = conMeses.Version, meses = new Dictionary<string, int[]> { [tutorias.Clave!] = tutorias.Meses } }));
        Assert.Equal(tutorias.Meses, sinEditar.Actividades.Single(a => a.Clave == tutorias.Clave).Meses);

        await using (var scope = fixture.App.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<TutoriaDbContext>();
            db.ActividadesPlan.Add(new ActividadPlanEntity
            {
                Id = "PLAN-PRUEBA-MESES", EscuelaId = "E-IIS", SemestreId = "2026-II", ResponsableId = "DOC-0421",
                Actividad = "Feria ficticia de tutoría", Meta = "Meta ficticia", FechaInicio = $"{conMeses.Anio}-09-04",
                FechaFin = $"{conMeses.Anio}-11-20", Evidencia = "Evidencia ficticia", Aprobacion = "Aprobación ficticia",
            });
            await db.SaveChangesAsync();
        }
        var conPropia = await Ok<PlanAccionDto>(await comision.GetAsync("/api/plan-accion"));
        var propia = Assert.Single(conPropia.Actividades, a => a.Origen == "escuela" && a.Actividad == "Feria ficticia de tutoría");
        Assert.Equal([9, 10, 11], propia.Meses);
        Assert.Equal(HttpStatusCode.BadRequest, (await comision.PutAsJsonAsync("/api/plan-accion/meses",
            new { version = conPropia.Version, meses = new Dictionary<string, int[]> { [propia.Clave!] = [4] } })).StatusCode);
        var movida = await Ok<PlanAccionDto>(await comision.PutAsJsonAsync("/api/plan-accion/meses",
            new { version = conPropia.Version, meses = new Dictionary<string, int[]> { [propia.Clave!] = [10] } }));
        Assert.Equal([10], movida.Actividades.Single(a => a.Clave == propia.Clave).Meses);
        var igualada = await Ok<PlanAccionDto>(await comision.PutAsJsonAsync("/api/plan-accion/meses",
            new { version = movida.Version, meses = new Dictionary<string, int[]> { [propia.Clave!] = [9, 10, 11] } }));
        Assert.Equal([9, 10, 11], igualada.Actividades.Single(a => a.Clave == propia.Clave).Meses);

        var actual = await Ok<AportePatDto>(await comision.GetAsync("/api/plan-accion/mi-aporte"));
        await Ok<AportePatDto>(await comision.PutAsJsonAsync("/api/plan-accion/mi-aporte", new
        {
            version = actual.Version, dni = "40000421", horasSemanales = 2, dia = "Jueves", horaInicio = "10:00", horaFin = "12:00", lugar = "Oficina ficticia",
        }));
        var archivo = await Ok<ArchivoDto>(await comision.GetAsync("/api/plan-accion/word"));
        Assert.EndsWith(".docx", archivo.Nombre, StringComparison.Ordinal);
        using var zip = new ZipArchive(new MemoryStream(archivo.Contenido));
        using var lector = new StreamReader(zip.GetEntry("word/document.xml")!.Open());
        var documento = await lector.ReadToEndAsync();
        Assert.DoesNotContain("{{", documento);
        Assert.Contains("FACULTAD DE PRUEBA FICTICIA", documento);
        Assert.Contains("40000421", documento);
        Assert.Contains("Estudiante ficticio", documento);
        Assert.DoesNotContain("Esta relación se incorporará", documento);
        Assert.Contains("Tabla 3", documento);
        Assert.Contains("w:styleId=\"TextoAPA\"", await LeerEntrada(zip, "word/styles.xml"));
        Assert.Contains("PAGE", await LeerEntrada(zip, "word/header1.xml"));
        System.Xml.Linq.XDocument.Parse(documento);

        await using var verificacion = fixture.App.Services.CreateAsyncScope();
        var auditoria = verificacion.ServiceProvider.GetRequiredService<TutoriaDbContext>();
        Assert.True(await auditoria.Auditoria.AnyAsync(a => a.Accion == "pat.word"));
    }

    [Theory]
    [InlineData("0020199999", null, 2019)]
    [InlineData("2023010456", null, 2023)]
    [InlineData("ABC", "2021-03-29", 2021)]
    [InlineData("ABC", null, null)]
    public void AnioDeIngresoSaleDelCodigoODeLaFicha(string codigo, string? ingreso, int? esperado) =>
        Assert.Equal(esperado, PlanAccionService.AnioIngreso(codigo, ingreso));

    [Fact]
    public void AgrupaComoLosPlanesOficiales()
    {
        TutoradoPatDto Fila(string codigo) => new(codigo, "APELLIDO, NOMBRE", 100, null);
        var grupos = PlanAccionService.AgruparPorIngreso(
            [(Fila("1"), 2015), (Fila("2"), 2020), (Fila("3"), 2022), (Fila("4"), 2027), (Fila("5"), null)], 2027);
        Assert.Equal(["Alumnos activos del año 2015 a 2021", "Alumnos activos del año 2022", "Primer año (ingresantes 2027)",
            "Alumnos activos sin año de ingreso registrado"], grupos.Select(g => g.Titulo));
    }

    [Theory]
    [InlineData("INGENIERIA EN INFORMATICA Y SISTEMAS", "Ingeniería en Informática y Sistemas")]
    [InlineData("ADMINISTRACION", "Administración")]
    [InlineData("Zootecnia", "Zootecnia")]
    public void CorrigeNombresDelPadron(string nombre, string esperado) => Assert.Equal(esperado, PlanAccionService.NombrePropio(nombre));

    [Theory]
    [InlineData("2026-09-30T23:00:00-05:00", 2026)]
    [InlineData("2026-10-01T00:00:00-05:00", 2027)]
    [InlineData("2026-03-15T12:00:00Z", 2026)]
    public void ElPlanSiguienteRigeDesdeOctubre(string ahora, int esperado) =>
        Assert.Equal(esperado, PlanAccionService.AnioVigente(DateTimeOffset.Parse(ahora, System.Globalization.CultureInfo.InvariantCulture)));
}
