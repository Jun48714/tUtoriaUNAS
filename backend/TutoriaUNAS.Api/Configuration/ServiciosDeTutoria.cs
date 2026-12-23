using TutoriaUNAS.Api.Services;
using TutoriaUNAS.Api.Services.Padron;

namespace TutoriaUNAS.Api.Configuration;

/// <summary>Servicios de aplicación del portal, cada uno detrás de su interfaz.</summary>
public static class ServiciosDeTutoria
{
    public static IServiceCollection AddServiciosDeTutoria(this IServiceCollection services)
    {
        services.AddScoped<ISystemStatusService, SystemStatusService>();
        services.AddScoped<IDemoOverviewService, DemoOverviewService>();
        services.AddScoped<CatalogoFormatos>();
        services.AddScoped<IEditorFormatosService, EditorFormatosService>();
        services.AddScoped<ITutoriaContext, TutoriaContext>();
        services.AddScoped<IEstadoTutoriaService, EstadoTutoriaService>();
        services.AddScoped<IDocumentosService, DocumentosService>();
        services.AddScoped<IAgendaService, AgendaService>();
        services.AddScoped<ISistemaService, SistemaService>();
        services.AddScoped<IComunicacionService, ComunicacionService>();
        services.AddScoped<IGestionSistemaService, GestionSistemaService>();
        services.AddScoped<IMonitoreoService, MonitoreoService>();
        services.AddScoped<IPlanAccionService, PlanAccionService>();
        services.AddScoped<IConstanciasService, ConstanciasService>();
        services.AddScoped<ICalendarioService, CalendarioService>();
        services.AddSingleton<ImportacionesPendientes>();
        services.AddScoped<IImportadorPadronService, ImportadorPadronService>();
        services.AddOptions<RespaldosOptions>().BindConfiguration(RespaldosOptions.SectionName);
        services.AddScoped<IRespaldosRepositorio, RespaldosRepositorio>();
        services.AddScoped<IRespaldosService, RespaldosService>();
        // Sin registro de solicitudes: la dirección consultada contiene el DNI del estudiante.
        services.AddHttpClient(BienestarService.ClienteHttp, c => { c.Timeout = TimeSpan.FromSeconds(15); c.MaxResponseContentBufferSize = 2_000_000; })
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { AllowAutoRedirect = false }).RemoveAllLoggers();
        services.AddScoped<IBienestarService, BienestarService>();
        return services;
    }
}
