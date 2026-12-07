using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Options;
using TutoriaUNAS.Api.Entities;
using TutoriaUNAS.Api.Services.Accounts;

namespace TutoriaUNAS.Api.Configuration;

/// <summary>Cuentas institucionales, autenticación, límites por IP y CORS.</summary>
public static class ServiciosDeSeguridad
{
    public const string PoliticaCors = "Frontend";
    private const string EsquemaLocal = "LocalDevelopment";
    private static readonly TimeSpan DuracionDelToken = TimeSpan.FromHours(8);

    public static WebApplicationBuilder AddCuentasInstitucionales(this WebApplicationBuilder builder, CuentasOptions cuentas)
    {
        var services = builder.Services;
        services.AddOptions<CuentasOptions>().BindConfiguration("Cuentas")
            .Validate(o => o.Valida(), "Configura los dominios, la clave de códigos y la URL de acceso de cuentas.")
            .ValidateOnStart();
        services.AddOptions<SmtpCuentaOptions>().BindConfiguration("SmtpCuentas");
        if (cuentas.Enabled) AddProteccionDeDatos(services, cuentas);

        services.Configure<PasswordHasherOptions>(o => o.IterationCount = 210000);
        services.AddSingleton<IPasswordHasher<CredencialCuentaEntity>, PasswordHasher<CredencialCuentaEntity>>();
        services.AddScoped<SeguridadCuenta>();
        services.AddScoped<CredencialesCuentaService>();
        services.AddSingleton<LimiteLoginsFallidos>();
        services.AddScoped<IVerificacionCuentaService, VerificacionCuentaService>();
        services.AddScoped<ICuentasAdminService, CuentasAdminService>();
        services.AddScoped<ColaCorreoCuenta>();
        services.AddOptions<RecordatoriosOptions>().BindConfiguration("Recordatorios");
        services.AddScoped<RecordatoriosService>();
        AddEnvioDeCorreo(builder);
        return builder;
    }

    private static void AddProteccionDeDatos(IServiceCollection services, CuentasOptions cuentas)
    {
        var protection = services.AddDataProtection().SetApplicationName("TutoriaUNAS.Accounts.v1");
        if (cuentas.KeyRingPath.Length > 0) protection.PersistKeysToFileSystem(new DirectoryInfo(cuentas.KeyRingPath));
        if (OperatingSystem.IsWindows()) protection.ProtectKeysWithDpapi();
    }

    // Microsoft Graph si está configurado; si no, el adaptador SMTP anterior.
    private static void AddEnvioDeCorreo(WebApplicationBuilder builder)
    {
        var services = builder.Services;
        services.AddOptions<GraphCuentaOptions>().BindConfiguration("GraphCuentas");
        services.AddHttpClient("graph-cuentas", c => c.Timeout = TimeSpan.FromSeconds(30));
        services.AddSingleton<GraphTokenCache>();
        if (builder.Configuration.GetSection("GraphCuentas").Get<GraphCuentaOptions>()?.Configurado == true)
            services.AddScoped<ICorreoCuentaSender, GraphCuentaSender>();
        else services.AddScoped<ICorreoCuentaSender, SmtpCuentaSender>();
    }

    public static WebApplicationBuilder AddAutenticacion(this WebApplicationBuilder builder, CuentasOptions cuentas, bool accesoLocal)
    {
        if (accesoLocal && (!builder.Environment.IsDevelopment() || builder.Configuration.GetValue<bool>("Authentication:Enabled")))
            throw new InvalidOperationException("El acceso ficticio solo se permite en Development y separado del proveedor institucional.");

        var esquemaPredeterminado = accesoLocal ? EsquemaLocal : cuentas.Enabled ? SeguridadCuenta.Scheme : JwtBearerDefaults.AuthenticationScheme;
        builder.Services.AddAuthentication(esquemaPredeterminado)
            .AddJwtBearer()
            .AddBearerToken(EsquemaLocal, options => options.BearerTokenExpiration = DuracionDelToken)
            .AddBearerToken(SeguridadCuenta.Scheme, options => options.BearerTokenExpiration = DuracionDelToken);
        builder.Services.AddOptions<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme)
            .Configure<IOptions<IdentityOptions>>(ConfigurarJwt);
        builder.Services.AddOptions<IdentityOptions>().BindConfiguration(IdentityOptions.SectionName)
            .Validate(options => options.IsValid(), "La autenticación requiere una Authority HTTPS y un Audience.")
            .ValidateOnStart();

        builder.Services.AddAuthorizationBuilder().AddPolicy(RoleNames.TutoringAccessPolicy, policy =>
        {
            if (cuentas.Enabled)
            {
                policy.AddAuthenticationSchemes(SeguridadCuenta.Scheme);
                if (accesoLocal) policy.AddAuthenticationSchemes(EsquemaLocal);
                if (builder.Configuration.GetValue<bool>("Authentication:Enabled")) policy.AddAuthenticationSchemes(JwtBearerDefaults.AuthenticationScheme);
            }
            policy.RequireAuthenticatedUser().RequireRole(RoleNames.Student, RoleNames.Tutor, RoleNames.Coordination);
        });
        return builder;
    }

    private static void ConfigurarJwt(JwtBearerOptions options, IOptions<IdentityOptions> identity)
    {
        options.MapInboundClaims = false;
        options.TokenValidationParameters.RoleClaimType = "role";
        options.TokenValidationParameters.NameClaimType = "sub";
        options.TokenValidationParameters.ValidateIssuer = true;
        options.TokenValidationParameters.ValidateAudience = true;
        options.TokenValidationParameters.ValidateLifetime = true;
        options.TokenValidationParameters.ValidateIssuerSigningKey = true;
        options.RequireHttpsMetadata = true;
        options.IncludeErrorDetails = false;
        if (!identity.Value.Enabled) return;
        options.Authority = identity.Value.Authority;
        options.Audience = identity.Value.Audience;
    }

    public static IServiceCollection AddLimitesPorIp(this IServiceCollection services, CuentasOptions cuentas) =>
        services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.AddPolicy("account-check", PorIp(40));
            options.AddPolicy("account-mail", PorIp(cuentas.IpCodigosPorMinuto));
            options.AddPolicy("account-verify", PorIp(cuentas.IpVerificacionesPorMinuto));
        });

    private static Func<HttpContext, RateLimitPartition<string>> PorIp(int permisosPorMinuto) =>
        http => RateLimitPartition.GetFixedWindowLimiter(
            http.Connection.RemoteIpAddress?.ToString() ?? "local",
            _ => new FixedWindowRateLimiterOptions { PermitLimit = permisosPorMinuto, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 });

    public static IServiceCollection AddCorsDelPortal(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddOptions<CorsOptions>().BindConfiguration(CorsOptions.SectionName)
            .Validate(options => options.IsValid(), "CORS requiere orígenes explícitos válidos, sin comodines ni rutas.")
            .ValidateOnStart();
        return services.AddCors(options => options.AddPolicy(PoliticaCors, policy =>
        {
            var cors = configuration.GetSection(CorsOptions.SectionName).Get<CorsOptions>() ?? new();
            policy.WithOrigins(cors.AllowedOrigins).WithMethods("GET", "POST", "PUT", "DELETE")
                .WithHeaders("Content-Type", "Authorization", "If-None-Match").WithExposedHeaders("ETag");
        }));
    }
}
