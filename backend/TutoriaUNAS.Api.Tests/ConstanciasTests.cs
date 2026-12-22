using System.Net;
using System.Net.Http.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TutoriaUNAS.Api.Data;
using TutoriaUNAS.Api.Domain;
using TutoriaUNAS.Api.DTOs;
using TutoriaUNAS.Api.Entities;

namespace TutoriaUNAS.Api.Tests;

public sealed class ConstanciasUnitTests
{
    [Fact]
    public void PlantillaBaseNoContieneNombresPersonalesYResuelveTokens()
    {
        var basePlantilla = PlantillaConstancia.PorDefecto(PlantillaConstancia.AmbitoInstitucional);
        Assert.Equal(3, basePlantilla.Firmantes.Length);
        Assert.All(basePlantilla.Firmantes, f => Assert.Equal("", f.Nombre));

        var suscribe = PlantillaConstancia.ResolverTokens(
            basePlantilla.CargoSuscribe,
            "Facultad de Recursos Naturales Renovables",
            "Ingeniería Ambiental");
        Assert.Contains("FACULTAD DE RECURSOS NATURALES RENOVABLES", suscribe);

        Assert.Equal("EPIIS", PlantillaConstancia.SiglaEscuela("IIS", "E-IIS"));
        Assert.Equal("EPIA", PlantillaConstancia.SiglaEscuela("EPIA", "E-IA"));
        Assert.Equal("FRNR", PlantillaConstancia.SiglaFacultad("FRNR", "Facultad de Recursos Naturales Renovables"));
        Assert.Equal("001-2026-EPIA-FRNR-UNAS", PlantillaConstancia.NumeroConstancia(1, 2026, "EPIA", "FRNR"));
    }

    [Theory]
    [InlineData(null, true)]
    [InlineData("", true)]
    [InlineData("/assets/logo-epia.png", true)]
    [InlineData("https://tutoria.unas.edu.pe/assets/logo.png", true)]
    [InlineData("javascript:alert(1)", false)]
    [InlineData("http://inseguro.ejemplo/logo.png", false)]
    [InlineData("/assets/../secret.png", false)]
    public void ValidaUrlLogoDeFormaSegura(string? url, bool esperado)
    {
        Assert.Equal(esperado, PlantillaConstancia.UrlLogoValida(url));
    }
}

public sealed class ConstanciasIntegrationTests(PostgresFixture fixture) : IClassFixture<PostgresFixture>
{
    private static async Task<T> Ok<T>(HttpResponseMessage response)
    {
        Assert.True(response.IsSuccessStatusCode, $"{response.StatusCode}: {await response.Content.ReadAsStringAsync()}");
        return (await response.Content.ReadFromJsonAsync<T>())!;
    }

    [PostgresFact]
    public async Task SoloAdminEmiteYAnulaCoordinadorTutorSoloVeFaltantesYDocenteVeSuAvance()
    {
        // Designa a DOC-0422 como tutor coordinador de escuela para comprobar vista de solo lectura.
        await using (var scope = fixture.App.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<TutoriaDbContext>();
            await db.Usuarios.Where(u => u.PersonaId == "DOC-0422" && u.Rol == "tutor")
                .ExecuteUpdateAsync(u => u.SetProperty(x => x.CoordinadorEscuela, true));
        }

        using var admin = await fixture.Login("coordinacion.tutoria", "coordinacion");
        using var tutor = await fixture.Login("DOC-0421", "tutor");
        using var tutorCoord = await fixture.Login("DOC-0422", "tutor");
        using var estudiante = await fixture.Login("2023010456", "estudiante");
        using var anonimo = fixture.App.CreateClient();

        // Estudiante no puede consultar el módulo de constancias.
        Assert.Equal(HttpStatusCode.Forbidden, (await estudiante.GetAsync("/api/constancias")).StatusCode);

        // Ni el docente tutor ni el tutor coordinador pueden emitir ni configurar plantilla.
        Assert.Equal(HttpStatusCode.Forbidden, (await tutor.PostAsJsonAsync("/api/constancias",
            new EmitirConstanciaDto("DOC-0421", "2026-II", "OFICIO N.° 001-2026-UNAS/FIIS"))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await tutorCoord.PostAsJsonAsync("/api/constancias",
            new EmitirConstanciaDto("DOC-0421", "2026-II", "OFICIO N.° 001-2026-UNAS/FIIS"))).StatusCode);

        // Prepara el informe F02 en estado "enviado" (pendiente de aprobación por Admin).
        var informeId = "INST-F02-2026-II-DOC-0421";
        await using (var scope = fixture.App.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<TutoriaDbContext>();
            var existente = await db.Instrumentos.FindAsync(informeId);
            if (existente is null)
            {
                db.Instrumentos.Add(new InstrumentoEntity
                {
                    Id = informeId,
                    Formato = "F02",
                    EscuelaId = "E-IIS",
                    SemestreId = "2026-II",
                    TutorId = "DOC-0421",
                    Estado = "enviado",
                    Avance = 100,
                    Version = 1,
                    Creado = DateTimeOffset.UtcNow,
                    Actualizado = DateTimeOffset.UtcNow,
                    Enviado = DateTimeOffset.UtcNow,
                });
            }
            else
            {
                existente.Estado = "enviado";
            }
            await db.SaveChangesAsync();
        }

        // Docente tutor ve su seguimiento personal y qué le falta exactamente.
        var panelTutorPrevio = await Ok<PanelConstanciasDto>(await tutor.GetAsync("/api/constancias?semestreId=2026-II"));
        Assert.False(panelTutorPrevio.EsSeguimientoEscuela);
        Assert.False(panelTutorPrevio.PuedeEmitir);
        Assert.NotNull(panelTutorPrevio.MiSeguimiento);
        Assert.Equal(5, panelTutorPrevio.MiSeguimiento!.Requisitos.Length);
        Assert.Contains(panelTutorPrevio.MiSeguimiento.Faltantes, f => f.Contains("Aprobación del informe F02", StringComparison.Ordinal));

        // Coordinador tutor ve a todos los docentes de su escuela en modo solo lectura (sin poder emitir).
        var panelCoordTutor = await Ok<PanelConstanciasDto>(await tutorCoord.GetAsync("/api/constancias?semestreId=2026-II"));
        Assert.True(panelCoordTutor.EsSeguimientoEscuela);
        Assert.False(panelCoordTutor.PuedeEmitir);
        Assert.False(panelCoordTutor.PuedeConfigurar);
        Assert.Contains(panelCoordTutor.Elegibles, e => e.TutorId == "DOC-0421" && e.Faltantes.Length > 0);
        Assert.NotNull(panelCoordTutor.MiSeguimiento);

        // Sin F02 aprobado, ni siquiera Admin puede emitir (409 Conflict).
        var sinAprobar = await admin.PostAsJsonAsync("/api/constancias",
            new EmitirConstanciaDto("DOC-0421", "2026-II", "OFICIO N.° 000457-2026-UNAS/FIIS"));
        Assert.Equal(HttpStatusCode.Conflict, sinAprobar.StatusCode);

        // Administración aprueba el informe F02.
        await using (var scope = fixture.App.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<TutoriaDbContext>();
            var informe = await db.Instrumentos.SingleAsync(i => i.Id == informeId);
            informe.Estado = "aprobado";
            informe.RevisadoPor = "Administración Institucional Ficticia";
            await db.SaveChangesAsync();
        }

        // Administración configura plantilla institucional sin datos hardcodeados.
        var plantillaGuardada = await Ok<PlantillaConstanciaDto>(await admin.PutAsJsonAsync("/api/constancias/plantilla",
            new GuardarPlantillaConstanciaDto(
                0,
                PlantillaConstancia.DecenioBase,
                "Año de prueba configurable",
                PlantillaConstancia.ResolucionBase,
                "Tingo María",
                PlantillaConstancia.CargoSuscribeBase,
                PlantillaConstancia.TextoActividadesBase,
                null,
                [
                    new(1, "Dr. Autoridad Uno Ficticia", "Vicerrector Académico – UNAS", null, "digital"),
                    new(2, "Dr. Autoridad Dos Ficticia", "Decano", null, "sello"),
                    new(3, "Mg. Autoridad Tres Ficticia", "Presidente de la Comisión Permanente de Tutoría", null, "sello"),
                ])));
        Assert.Equal(1, plantillaGuardada.Version);

        // Administración emite la constancia.
        var emitida = await Ok<ConstanciaDto>(await admin.PostAsJsonAsync("/api/constancias",
            new EmitirConstanciaDto("DOC-0421", "2026-II", "OFICIO N.° 000457-2026-UNAS/FIIS", null, "el Mg.")));
        Assert.Equal("vigente", emitida.Estado);
        Assert.Contains("EPIIS-FIIS-UNAS", emitida.NumeroConstancia);
        Assert.Equal("Año de prueba configurable", emitida.Documento.NombreAnio);

        // No permite duplicar constancia vigente en el mismo semestre.
        var duplicada = await admin.PostAsJsonAsync("/api/constancias",
            new EmitirConstanciaDto("DOC-0421", "2026-II", "OFICIO N.° 000458-2026-UNAS/FIIS"));
        Assert.Equal(HttpStatusCode.Conflict, duplicada.StatusCode);

        // El tutor ve su constancia emitida y sus 5/5 requisitos cumplidos.
        var panelTutor = await Ok<PanelConstanciasDto>(await tutor.GetAsync("/api/constancias?semestreId=2026-II"));
        Assert.Contains(panelTutor.MisConstancias, c => c.Id == emitida.Id);
        Assert.Empty(panelTutor.MiSeguimiento!.Faltantes);

        // El coordinador tutor NO puede anularla (403).
        Assert.Equal(HttpStatusCode.Forbidden, (await tutorCoord.PostAsJsonAsync($"/api/constancias/{emitida.Id}/anular",
            new AnularConstanciaDto(emitida.Version, "Intento no autorizado"))).StatusCode);

        // Verificación pública por QR sin autenticación.
        var verificacion = await Ok<VerificacionConstanciaDto>(
            await anonimo.GetAsync($"/api/constancias/verificar/{emitida.CodigoVerificacion}"));
        Assert.True(verificacion.Valida);
        Assert.Equal(emitida.NumeroConstancia, verificacion.NumeroConstancia);

        // Administración anula con motivo y la verificación QR refleja la anulación.
        var anulada = await Ok<ConstanciaDto>(await admin.PostAsJsonAsync($"/api/constancias/{emitida.Id}/anular",
            new AnularConstanciaDto(emitida.Version, "Corrección de grado académico")));
        Assert.Equal("anulada", anulada.Estado);

        var verificacionAnulada = await Ok<VerificacionConstanciaDto>(
            await anonimo.GetAsync($"/api/constancias/verificar/{emitida.CodigoVerificacion}"));
        Assert.False(verificacionAnulada.Valida);
        Assert.Equal("anulada", verificacionAnulada.Estado);
        Assert.Equal("Corrección de grado académico", verificacionAnulada.MotivoAnulacion);
    }
}
