using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using TutoriaUNAS.Api.Data;
using TutoriaUNAS.Api.Domain;
using TutoriaUNAS.Api.DTOs;
using TutoriaUNAS.Api.Services;

namespace TutoriaUNAS.Api.Tests;

public sealed class BienestarUnitTests
{
    [Theory]
    [InlineData("https://bienestar.unas.edu.pe/api/historial?{tipo}={valor}", false, true)]
    [InlineData("https://bienestar.unas.edu.pe/api/historial", false, false)]
    [InlineData("http://bienestar.unas.edu.pe/api/{valor}", false, false)]
    [InlineData("https://unas.edu.pe.ejemplo.com/{valor}", false, false)]
    [InlineData("https://falsounas.edu.pe/{valor}", false, false)]
    [InlineData("https://usuario:clave@bienestar.unas.edu.pe/{valor}", false, false)]
    [InlineData("http://127.0.0.1:9000/{valor}", false, false)]
    [InlineData("http://127.0.0.1:9000/{valor}", true, true)]
    public void SoloAceptaDireccionesSegurasDeLaUniversidad(string url, bool local, bool esperado) =>
        Assert.Equal(esperado, HistorialBienestar.Direccion(url, "dni", "00000001", local) is not null);

    [Fact]
    public void DistingueDatoAusenteDeListaVaciaYNormalizaFechas()
    {
        var rutas = HistorialBienestar.Campos.ToDictionary(c => c.Id, c => c.Ruta);
        var (historial, faltantes) = HistorialBienestar.Interpretar(JsonDatos.Elemento("""
            {"estudiante":{"nombre":"Ana","historialAl":"23/12/2026"},"bolsaTrabajo":{"postulaciones":[]},"atenciones":{"medicina":[{},{}],"enfermeria":0}}
            """), rutas, "prueba");

        Assert.Equal("2026-12-23", historial.Estudiante.HistorialAl);
        Assert.Empty(historial.BolsaTrabajo!);
        Assert.Null(historial.Comedor);
        Assert.Equal([2, 0, null, null, null], historial.Atenciones.Select(a => a.Total));
        Assert.Contains("Listas: Uso del comedor", faltantes);
        Assert.DoesNotContain("Estudiante: Nombre completo", faltantes);
    }
}

public sealed class BienestarIntegrationTests(PostgresFixture fixture) : IClassFixture<PostgresFixture>
{
    private const string Prueba = """{"estudiante":{"nombre":"Estudiante De Prueba","dni":"00000001","codigo":"20990001"},"comedor":{"postulaciones":[{"convocatoria":"2024-II","fecha":"2024-09-05","estado":"Beneficiario"}]}}""";
    private const string RespuestaApi = """{"data":[{"alumno":"Estudiante De La Api","documento":"00000002","cod":20990002,"comidas":[{"periodo":"2024-2","ingreso":"09/09/2024"}]}]}""";

    private sealed class ApiSimulada : HttpMessageHandler
    {
        public HttpRequestMessage? Ultima { get; private set; }
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Ultima = request;
            var consulta = request.RequestUri!.Query;
            var estado = consulta.EndsWith("00000404", StringComparison.Ordinal) ? HttpStatusCode.NotFound :
                consulta.EndsWith("00000401", StringComparison.Ordinal) ? HttpStatusCode.Unauthorized : HttpStatusCode.OK;
            var cuerpo = consulta.EndsWith("00000500", StringComparison.Ordinal) ? "<html>" : RespuestaApi;
            return Task.FromResult(new HttpResponseMessage(estado) { Content = new StringContent(cuerpo, Encoding.UTF8, "application/json") });
        }
    }

    private static Task<HttpResponseMessage> Consultar(HttpClient cliente, string valor, string tipo = "dni") =>
        cliente.PostAsJsonAsync("/api/bienestar/consultar", new ConsultaBienestarInput(tipo, valor));

    [PostgresFact]
    public async Task MuestraLaPruebaYAlActivarLaApiCargaSusDatosConCamposConfigurables()
    {
        using var api = new ApiSimulada();
        await using var app = fixture.App.WithWebHostBuilder(b => b.ConfigureTestServices(s =>
            s.AddHttpClient(BienestarService.ClienteHttp).ConfigurePrimaryHttpMessageHandler(() => api)));
        using var admin = app.CreateClient();
        var login = await admin.PostAsJsonAsync("/api/auth/login", new { identifier = "coordinacion.tutoria", role = "coordinacion", password = "tutoria2026" });
        login.EnsureSuccessStatusCode();
        admin.DefaultRequestHeaders.Authorization = new("Bearer", (await login.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("accessToken").GetString());

        using var anonimo = app.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await anonimo.GetAsync("/api/bienestar/conexion")).StatusCode);
        using var tutor = await fixture.Login("DOC-0421", "tutor");
        Assert.Equal(HttpStatusCode.Forbidden, (await Consultar(tutor, "00000001")).StatusCode);

        Assert.Equal(HttpStatusCode.Conflict, (await Consultar(admin, "00000001")).StatusCode);

        // Sin API: responde la prueba guardada, solo para ese estudiante.
        var input = new ConexionBienestarInput(false, "", null, null, null, Prueba, 0);
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync("/api/bienestar/conexion", input)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await admin.PutAsJsonAsync("/api/bienestar/conexion", input)).StatusCode);
        var prueba = (await (await Consultar(admin, "20990001", "codigo")).Content.ReadFromJsonAsync<HistorialBienestarDto>())!;
        Assert.Equal(("prueba", "Estudiante De Prueba", "2024-09-05"), (prueba.Origen, prueba.Estudiante.Nombre, prueba.Comedor!.Single().Fecha));
        Assert.Equal(HttpStatusCode.NotFound, (await Consultar(admin, "00000009")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Consultar(admin, "123")).StatusCode);

        // Con API: los nombres de sus campos se indican en la conexión, sin tocar el código.
        input = new(true, "https://bienestar.unas.edu.pe/api?{tipo}={valor}", "X-Api-Key", "secreta-123", new()
        {
            ["nombre"] = "data.0.alumno", ["dni"] = "data.0.documento", ["codigo"] = "data.0.cod",
            ["comedorUsos"] = "data.0.comidas", ["usoCiclo"] = "periodo", ["usoRegistro"] = "ingreso",
        }, Prueba, 1);
        var probada = (await (await admin.PostAsJsonAsync("/api/bienestar/probar", new PruebaBienestarInput(input, new("dni", "00000002"))))
            .Content.ReadFromJsonAsync<PruebaBienestarDto>())!;
        Assert.Contains("alumno", probada.CamposRecibidos);
        Assert.Contains("Estudiante: Escuela", probada.Faltantes);
        Assert.Equal("prueba", (await (await Consultar(admin, "00000001")).Content.ReadFromJsonAsync<HistorialBienestarDto>())!.Origen);

        var guardada = await admin.PutAsJsonAsync("/api/bienestar/conexion", input);
        var texto = await guardada.Content.ReadAsStringAsync();
        Assert.Equal(HttpStatusCode.OK, guardada.StatusCode);
        Assert.DoesNotContain("secreta-123", texto, StringComparison.Ordinal);

        var real = (await (await Consultar(admin, "00000002")).Content.ReadFromJsonAsync<HistorialBienestarDto>())!;
        Assert.Equal(("api", "20990002", "2024-09-09"), (real.Origen, real.Estudiante.Codigo, real.UsosComedor!.Single().Registro));
        Assert.Equal("secreta-123", api.Ultima!.Headers.GetValues("X-Api-Key").Single());

        Assert.Equal(HttpStatusCode.NotFound, (await Consultar(admin, "00000404")).StatusCode);
        Assert.Equal(HttpStatusCode.BadGateway, (await Consultar(admin, "00000401")).StatusCode);
        Assert.Equal(HttpStatusCode.BadGateway, (await Consultar(admin, "00000500")).StatusCode);
        Assert.Equal(HttpStatusCode.BadGateway, (await Consultar(admin, "00000003")).StatusCode);

        // Sin escribir la clave se conserva, salvo que cambie el servidor.
        input = input with { Clave = null, Version = 2 };
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync("/api/bienestar/conexion", input with { Url = "https://otro.unas.edu.pe/{valor}" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsJsonAsync("/api/bienestar/conexion", input with { Url = "https://ejemplo.com/{valor}" })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync("/api/bienestar/conexion", input)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Consultar(admin, "00000002")).StatusCode);
        Assert.Equal("secreta-123", api.Ultima!.Headers.GetValues("X-Api-Key").Single());

        // Al desactivar la API vuelve la prueba, aunque los campos configurados sean otros.
        Assert.Equal(HttpStatusCode.OK, (await admin.PutAsJsonAsync("/api/bienestar/conexion", input with { Activa = false, Version = 3 })).StatusCode);
        Assert.Equal("Estudiante De Prueba", (await (await Consultar(admin, "00000001")).Content.ReadFromJsonAsync<HistorialBienestarDto>())!.Estudiante.Nombre);

        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<TutoriaDbContext>();
        Assert.DoesNotContain("secreta-123", (await db.ConexionesExternas.AsNoTracking().SingleAsync()).ClaveProtegida!, StringComparison.Ordinal);
        Assert.Equal(2, await db.Auditoria.CountAsync(a => a.Accion == "consultar-bienestar" && a.RecursoId == "20990002"));
    }
}
