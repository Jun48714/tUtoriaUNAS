using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.Extensions.Logging.EventLog;
using TutoriaUNAS.Api.Cli;
using TutoriaUNAS.Api.Configuration;

if (ComandosAdministrativos.GenerarScriptDeEsquema(args)) return;

var builder = WebApplication.CreateBuilder(args);
// El desarrollo local no requiere permisos sobre el registro de eventos de Windows.
// Consola y los demás proveedores conservan sus mensajes y errores.
if (builder.Environment.IsDevelopment() && OperatingSystem.IsWindows())
    builder.Logging.AddFilter<EventLogLoggerProvider>(_ => false);
var configuracionLocal = Environment.GetEnvironmentVariable("TUTORIA_LOCAL_CONFIG");
if (builder.Environment.IsDevelopment() && !string.IsNullOrEmpty(configuracionLocal))
    builder.Configuration.AddJsonFile(configuracionLocal, optional: false);

var accesoLocal = builder.Configuration.GetValue<bool>("LocalDevelopment:Enabled");
var cuentas = builder.Configuration.GetSection("Cuentas").Get<CuentasOptions>() ?? new();
var baseDeDatos = builder.Configuration.GetSection(DatabaseOptions.SectionName).Get<DatabaseOptions>() ?? new();

builder.AddCuentasInstitucionales(cuentas).AddAutenticacion(cuentas, accesoLocal);
builder.Services
    .AddApiBase()
    .AddServiciosDeTutoria()
    .AddLimitesPorIp(cuentas)
    .AddPersistencia(builder.Configuration, baseDeDatos)
    .AddTareasEnSegundoPlano(builder.Configuration, baseDeDatos, cuentas)
    .AddCompresionDeRespuestas()
    .AddCorsDelPortal(builder.Configuration);

var app = builder.Build();
if (await ComandosAdministrativos.Ejecutar(app, args, cuentas, accesoLocal)) return;

app.Use((http, next) =>
{
    // OnStarting: el manejador de errores limpia las cabeceras; así también salen en las respuestas 500.
    http.Response.OnStarting(() =>
    {
        var cabeceras = http.Response.Headers;
        cabeceras.XContentTypeOptions = "nosniff";
        cabeceras.XFrameOptions = "DENY";
        cabeceras.ContentSecurityPolicy = "frame-ancestors 'none'";
        cabeceras["Referrer-Policy"] = "no-referrer";
        return Task.CompletedTask;
    });
    return next(http);
});
app.UseExceptionHandler();
app.UseStatusCodePages();
if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.UseSwaggerUI(options => options.SwaggerEndpoint("/openapi/v1.json", "Tutoría UNAS API v1"));
}
else
{
    app.UseHsts();
    app.UseHttpsRedirection();
}
app.UseWhen(http => HttpMethods.IsGet(http.Request.Method) && http.Request.Path.StartsWithSegments("/api"), api =>
{
    api.UseResponseCompression();
    api.UseMiddleware<EtiquetaRespuestaApi>();
});
app.UseCors(ServiciosDeSeguridad.PoliticaCors);
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();
app.MapHealthChecks("/health", new HealthCheckOptions { Predicate = _ => false }).AllowAnonymous();
app.MapHealthChecks("/health/ready", new HealthCheckOptions { Predicate = c => c.Tags.Contains("ready") }).AllowAnonymous();
app.MapControllers();
await app.RunAsync();
