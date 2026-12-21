using System.Text.Json;
using Microsoft.Extensions.Options;
using TutoriaUNAS.Api.Configuration;
using TutoriaUNAS.Api.Domain;
using TutoriaUNAS.Api.Entities;
using TutoriaUNAS.Api.Services;

namespace TutoriaUNAS.Api.Tests;

public sealed class RespaldosTests : IDisposable
{
    private readonly string _panelDir = Path.Combine(AppContext.BaseDirectory, $"tutoria-respaldos-test-{Guid.NewGuid():N}");

    public RespaldosTests()
    {
        Directory.CreateDirectory(Path.Combine(_panelDir, "state"));
        Directory.CreateDirectory(Path.Combine(_panelDir, "requests"));
    }

    public void Dispose()
    {
        if (Directory.Exists(_panelDir)) Directory.Delete(_panelDir, recursive: true);
    }

    private sealed class FakeContext(ActorTutoria actor, Exception? errorActor = null) : ITutoriaContext
    {
        public DateTimeOffset Ahora => DateTimeOffset.UnixEpoch;
        public string Hoy => "2026-12-18";
        public Task<ActorTutoria> Actor(CancellationToken ct) =>
            errorActor is not null ? Task.FromException<ActorTutoria>(errorActor) : Task.FromResult(actor);
        public Task<Microsoft.EntityFrameworkCore.Storage.IDbContextTransaction> Transaccion(ActorTutoria actor, CancellationToken ct, string? clave = null) => throw new NotSupportedException();
        public Task<PeriodoEntity> Periodo(ActorTutoria actor, CancellationToken ct) => throw new NotSupportedException();
        public Task ExigirPeriodoAbierto(ActorTutoria actor, CancellationToken ct) => throw new NotSupportedException();
        public Task<AsignacionEntity> Asignacion(ActorTutoria actor, string estudianteId, string semestre, CancellationToken ct) => throw new NotSupportedException();
        public void Auditar(ActorTutoria actor, string accion, string recurso, int version) { }
    }

    private sealed class FakeRepo(string validPassword = "ClaveSegura123!") : IRespaldosRepositorio
    {
        public string? UltimaAuditoria { get; private set; }
        public Task<bool> PasswordValida(ActorTutoria actor, string password, CancellationToken ct) =>
            Task.FromResult(password == validPassword);
        public Task RegistrarRestauracion(ActorTutoria actor, string snapshotId, CancellationToken ct)
        {
            UltimaAuditoria = $"restaurar-bd:{snapshotId}";
            return Task.CompletedTask;
        }
    }

    private static ActorTutoria CrearActor(bool adminInstitucional)
    {
        var usuario = new UsuarioEntity
        {
            Id = "USR-1",
            Subject = "USR-1",
            Issuer = "portal-account",
            Rol = "coordinacion",
            PersonaId = "PER-1",
            EscuelaId = "E-IIS",
            Identificador = "sgt@unas.edu.pe",
            Activo = true,
            AdminInstitucional = adminInstitucional,
        };
        return new ActorTutoria(usuario, new PersonaEntity { Id = "PER-1", EscuelaId = "E-IIS", DatosJson = "{}" }, []);
    }

    private RespaldosService CrearServicio(ITutoriaContext ctx, IRespaldosRepositorio? repo = null, string? dir = null) =>
        new(Options.Create(new RespaldosOptions { PanelDir = dir ?? _panelDir }), ctx, repo ?? new FakeRepo(), TimeProvider.System);

    [Fact]
    public async Task ObtenerEstadoLeeCatalogoYTareaYToleraCaidaDeBdDuranteRestauracion()
    {
        var snapId = new string('a', 64);
        await File.WriteAllTextAsync(Path.Combine(_panelDir, "state", "catalog.json"),
            $$"""{"schema_version":1,"timings":{"total_drive_seconds":89},"snapshots":[{"id":"{{snapId}}","short_id":"aaaaaaaa","is_latest":true}]}""");
        await File.WriteAllTextAsync(Path.Combine(_panelDir, "state", "job.json"),
            """{"status":"running","action":"restore","percent":58}""");

        var ctx = new FakeContext(CrearActor(true), new InvalidOperationException("DB resetting"));
        var svc = CrearServicio(ctx);

        var estado = await svc.ObtenerEstado(CancellationToken.None);

        Assert.True(estado.Disponible);
        Assert.NotNull(estado.Catalogo);
        Assert.NotNull(estado.TareaActual);
        Assert.Equal("running", estado.TareaActual!.Value.GetProperty("status").GetString());
    }

    [Fact]
    public async Task NoAdminInstitucionalEsRechazadoCon403()
    {
        var svc = CrearServicio(new FakeContext(CrearActor(false)));

        var ex = await Assert.ThrowsAsync<TutoriaError>(() =>
            svc.SolicitarRestauracion(new("latest", "ClaveSegura123!", "RESTAURAR"), CancellationToken.None));

        Assert.Equal(403, ex.Status);
    }

    [Fact]
    public async Task ConfirmacionOSnapshotInvalidosSonRechazadosCon400()
    {
        var svc = CrearServicio(new FakeContext(CrearActor(true)));

        var exConf = await Assert.ThrowsAsync<TutoriaError>(() =>
            svc.SolicitarRestauracion(new("latest", "ClaveSegura123!", "SI"), CancellationToken.None));
        Assert.Equal(400, exConf.Status);

        var exSnap = await Assert.ThrowsAsync<TutoriaError>(() =>
            svc.SolicitarRestauracion(new("../etc/passwd", "ClaveSegura123!", "RESTAURAR"), CancellationToken.None));
        Assert.Equal(400, exSnap.Status);
    }

    [Fact]
    public async Task PasswordIncorrectoDevuelve401YNoEscribeComando()
    {
        var svc = CrearServicio(new FakeContext(CrearActor(true)));

        var ex = await Assert.ThrowsAsync<TutoriaError>(() =>
            svc.SolicitarRestauracion(new("latest", "incorrecta", "RESTAURAR"), CancellationToken.None));

        Assert.Equal(401, ex.Status);
        Assert.False(File.Exists(Path.Combine(_panelDir, "requests", "command.json")));
    }

    [Fact]
    public async Task Rechaza409SiYaHayTareaEnCurso()
    {
        await File.WriteAllTextAsync(Path.Combine(_panelDir, "state", "job.json"),
            """{"status":"running","action":"backup"}""");
        var svc = CrearServicio(new FakeContext(CrearActor(true)));

        var ex = await Assert.ThrowsAsync<TutoriaError>(() =>
            svc.SolicitarRestauracion(new("latest", "ClaveSegura123!", "RESTAURAR"), CancellationToken.None));

        Assert.Equal(409, ex.Status);
    }

    [Fact]
    public async Task RestauracionValidaEscribeComandoAtomicoYAudita()
    {
        var snapId = new string('b', 64);
        await File.WriteAllTextAsync(Path.Combine(_panelDir, "state", "catalog.json"),
            $$"""{"schema_version":1,"timings":{"total_drive_seconds":91},"snapshots":[{"id":"{{snapId}}"}]}""");

        var repo = new FakeRepo();
        var svc = CrearServicio(new FakeContext(CrearActor(true)), repo);

        var res = await svc.SolicitarRestauracion(new(snapId, "ClaveSegura123!", "RESTAURAR"), CancellationToken.None);

        Assert.Equal("restore", res.Accion);
        Assert.Equal(91, res.TiempoEstimadoSegundos);
        Assert.Equal($"restaurar-bd:{snapId}", repo.UltimaAuditoria);

        var cmdPath = Path.Combine(_panelDir, "requests", "command.json");
        Assert.True(File.Exists(cmdPath));
        using var doc = JsonDocument.Parse(await File.ReadAllTextAsync(cmdPath));
        Assert.Equal(res.RequestId, doc.RootElement.GetProperty("request_id").GetString());
        Assert.Equal("restore", doc.RootElement.GetProperty("action").GetString());
        Assert.Equal(snapId, doc.RootElement.GetProperty("snapshot_id").GetString());
    }
}
