using System.IO.Compression;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.EntityFrameworkCore;
using TutoriaUNAS.Api.Data;
using TutoriaUNAS.Api.Domain;
using TutoriaUNAS.Api.Services;
using TutoriaUNAS.Api.Services.Accounts;

namespace TutoriaUNAS.Api.Configuration;

/// <summary>Base de datos, tareas en segundo plano, compresión y servicios comunes de la API.</summary>
public static class ServiciosDeInfraestructura
{
    public static IServiceCollection AddApiBase(this IServiceCollection services)
    {
        services.AddControllers(options => options.Filters.Add<PermisoTutoriaFilter>());
        services.AddOpenApi();
        services.AddProblemDetails();
        services.AddExceptionHandler<ApiExceptionHandler>();
        services.AddHealthChecks().AddCheck<DatabaseReadiness>("postgresql", tags: ["ready"]);
        services.AddSingleton(TimeProvider.System);
        services.AddHttpContextAccessor();
        return services;
    }

    public static IServiceCollection AddPersistencia(this IServiceCollection services, IConfiguration configuration, DatabaseOptions database)
    {
        services.AddOptions<DatabaseOptions>().BindConfiguration(DatabaseOptions.SectionName).ValidateOnStart();
        if (!database.Enabled)
        {
            services.AddScoped<TutoriaDbContext>(_ => throw new TutoriaError(503, "La persistencia institucional no está configurada."));
            return services;
        }

        var connectionString = configuration.GetConnectionString("Tutoria");
        if (string.IsNullOrWhiteSpace(connectionString)) throw new InvalidOperationException("Define ConnectionStrings__Tutoria al habilitar PostgreSQL.");
        // El pool reutiliza instancias del contexto entre solicitudes: el estado se consulta con frecuencia.
        services.AddDbContextPool<TutoriaDbContext>(options => options.UseNpgsql(connectionString));
        return services;
    }

    public static IServiceCollection AddTareasEnSegundoPlano(this IServiceCollection services, IConfiguration configuration, DatabaseOptions database, CuentasOptions cuentas)
    {
        if (!database.Enabled) return services;
        if (!configuration.GetValue<bool>("Tutoria:DisableDispatcher"))
        {
            services.AddHostedService<PublicadorAvisos>();
            services.AddHostedService<PrecalentamientoApi>();
        }
        if (cuentas.Enabled && !cuentas.DisableDispatcher)
        {
            services.AddHostedService<DespachadorCorreoCuenta>();
            services.AddHostedService<DespachadorRecordatorios>();
        }
        return services;
    }

    // Las consultas GET de la API se comprimen (JSON repetitivo: varias veces menos bytes). Las
    // escrituras y el inicio de sesión no se comprimen: un token emitido nunca viaja comprimido
    // junto a datos que controla el cliente.
    public static IServiceCollection AddCompresionDeRespuestas(this IServiceCollection services)
    {
        services.AddResponseCompression(options =>
        {
            options.EnableForHttps = true;
            options.Providers.Add<BrotliCompressionProvider>();
            options.Providers.Add<GzipCompressionProvider>();
            options.MimeTypes = ResponseCompressionDefaults.MimeTypes.Concat(["application/problem+json"]);
        });
        // Brotli calidad 4 (Optimal): ~15 % menos que Fastest en el estado institucional por ~20 ms de CPU; las consultas
        // sin cambios responden 304 sin cuerpo y no se comprimen.
        services.Configure<BrotliCompressionProviderOptions>(o => o.Level = CompressionLevel.Optimal);
        services.Configure<GzipCompressionProviderOptions>(o => o.Level = CompressionLevel.Fastest);
        return services;
    }
}
