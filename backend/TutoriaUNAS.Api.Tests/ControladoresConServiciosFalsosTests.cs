using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore.Storage;
using TutoriaUNAS.Api.Controllers;
using TutoriaUNAS.Api.Domain;
using TutoriaUNAS.Api.DTOs;
using TutoriaUNAS.Api.Entities;
using TutoriaUNAS.Api.Services;

namespace TutoriaUNAS.Api.Tests;

// Los controladores dependen de interfaces: se prueban sin base de datos ni servidor.
public sealed class ControladoresConServiciosFalsosTests
{
    private sealed class MonitoreoFalso(object respuesta) : IMonitoreoService
    {
        public CancellationToken TokenRecibido { get; private set; }

        public Task<object> Escuela(CancellationToken ct)
        {
            TokenRecibido = ct;
            return Task.FromResult(respuesta);
        }
    }

    [Fact]
    public async Task MonitoreoDelegaEnSuServicioYLeEntregaElTokenDeCancelacion()
    {
        var datos = new object();
        var servicio = new MonitoreoFalso(datos);
        using var cancelacion = new CancellationTokenSource();

        var respuesta = await new MonitoreoController(servicio).Escuela(cancelacion.Token);

        Assert.Same(datos, respuesta);
        Assert.Equal(cancelacion.Token, servicio.TokenRecibido);
    }

    private sealed class ContextoFalso(Exception? fallo = null) : ITutoriaContext
    {
        public DateTimeOffset Ahora => DateTimeOffset.UnixEpoch;
        public string Hoy => "1970-01-01";
        public Task<ActorTutoria> Actor(CancellationToken ct) =>
            fallo is null ? Task.FromResult(new ActorTutoria(new UsuarioEntity(), new PersonaEntity(), [])) : Task.FromException<ActorTutoria>(fallo);
        public Task<IDbContextTransaction> Transaccion(ActorTutoria actor, CancellationToken ct, string? clave = null) => throw new NotSupportedException();
        public Task<PeriodoEntity> Periodo(ActorTutoria actor, CancellationToken ct) => throw new NotSupportedException();
        public Task ExigirPeriodoAbierto(ActorTutoria actor, CancellationToken ct) => throw new NotSupportedException();
        public Task<AsignacionEntity> Asignacion(ActorTutoria actor, string estudianteId, string semestre, CancellationToken ct) => throw new NotSupportedException();
        public void Auditar(ActorTutoria actor, string accion, string recurso, int version) => throw new NotSupportedException();
    }

    private static AccessController ControladorConSesion(ITutoriaContext contexto) => new(contexto)
    {
        ControllerContext = new() { HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity(
            [new Claim("sub", "CTA-ficticia"), new Claim("role", "tutor")], "prueba")) } },
    };

    [Fact]
    public async Task AccessDevuelveLaIdentidadCuandoElContextoReconoceAlActor()
    {
        var resultado = await ControladorConSesion(new ContextoFalso()).GetIdentity(CancellationToken.None);

        var identidad = Assert.IsType<CurrentIdentityDto>(Assert.IsType<OkObjectResult>(resultado.Result).Value);
        Assert.Equal("CTA-ficticia", identidad.Subject);
        Assert.Equal(["tutor"], identidad.Roles);
    }

    [Fact]
    public async Task AccessNoOcultaElRechazoDelContexto()
    {
        var controlador = ControladorConSesion(new ContextoFalso(new TutoriaError(401, "Tu habilitación cambió.")));

        var error = await Assert.ThrowsAsync<TutoriaError>(() => controlador.GetIdentity(CancellationToken.None));

        Assert.Equal(401, error.Status);
    }
}
