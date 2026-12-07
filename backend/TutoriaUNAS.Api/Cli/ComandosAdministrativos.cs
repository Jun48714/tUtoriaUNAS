using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using TutoriaUNAS.Api.Configuration;
using TutoriaUNAS.Api.Correo;
using TutoriaUNAS.Api.Data;
using TutoriaUNAS.Api.Services.Accounts;

namespace TutoriaUNAS.Api.Cli;

/// <summary>
/// Tareas de mantenimiento que se piden con una bandera (<c>dotnet TutoriaUNAS.Api.dll --migrate</c>) y,
/// al terminar, cierran el proceso sin levantar el servidor.
/// </summary>
public static class ComandosAdministrativos
{
    public static bool GenerarScriptDeEsquema(string[] args)
    {
        if (!Tiene(args, "--schema-script")) return false;
        using var db = new TutoriaDbContext(new DbContextOptionsBuilder<TutoriaDbContext>().UseNpgsql("Host=127.0.0.1;Database=schema").Options);
        Console.Write(db.Database.GenerateCreateScript());
        return true;
    }

    /// <returns>Verdadero si se ejecutó un comando y el proceso debe terminar.</returns>
    public static async Task<bool> Ejecutar(WebApplication app, string[] args, CuentasOptions cuentas, bool accesoLocal)
    {
        if (Tiene(args, "--protect-smtp")) await ProtegerContrasenaSmtp(app);
        else if (Array.IndexOf(args, "--prepare-demo-forms") is var indice && indice >= 0) await PrepararFormulariosDePractica(app, args, indice, accesoLocal);
        else if (Tiene(args, "--recordatorios")) await EjecutarRecordatorios(app, cuentas);
        else if (Tiene(args, "--vista-plantillas")) await EscribirVistaDePlantillas();
        else if (Tiene(args, "--probar-correo")) await ProbarCorreo(app, args);
        else if (Tiene(args, "--crear-cuenta")) await CrearCuenta(app, cuentas);
        else if (Tiene(args, "--crear-cuentas-prueba")) await CrearCuentasDePrueba(app, cuentas);
        else return await MigrarYSembrar(app, args, cuentas);
        return true;
    }

    private static bool Tiene(string[] args, string bandera) => args.Contains(bandera, StringComparer.Ordinal);

    private static void ExigirCuentas(CuentasOptions cuentas, string mensaje)
    {
        if (!cuentas.Enabled) throw new InvalidOperationException(mensaje);
    }

    private static async Task ProtegerContrasenaSmtp(WebApplication app)
    {
        var secreto = Environment.GetEnvironmentVariable("TUTORIA_SMTP_PASSWORD") ?? throw new InvalidOperationException("Falta la contraseña SMTP en el entorno del proceso.");
        var ruta = app.Configuration.GetValue<string>("SmtpCuentas:PasswordFile") ?? throw new InvalidOperationException("Falta PasswordFile.");
        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(ruta))!);
        var temporal = ruta + "." + Guid.NewGuid().ToString("N") + ".tmp";
        var protector = app.Services.GetRequiredService<IDataProtectionProvider>().CreateProtector(SmtpCuentaSender.SecretPurpose);
        var protegido = protector.Protect(secreto.Replace(" ", "", StringComparison.Ordinal));
        await File.WriteAllTextAsync(temporal, System.Text.Json.JsonSerializer.Serialize(protegido));
        File.Move(temporal, ruta, overwrite: true);
        Console.WriteLine("Contraseña SMTP protegida para la identidad de este servidor.");
    }

    private static async Task PrepararFormulariosDePractica(WebApplication app, string[] args, int indice, bool accesoLocal)
    {
        if (!app.Environment.IsDevelopment() || !accesoLocal) throw new InvalidOperationException("Las prácticas solo se preparan en desarrollo local.");
        var codigo = args.ElementAtOrDefault(indice + 1) ?? throw new InvalidOperationException("Indica el código del alumno ficticio.");
        await using var scope = app.Services.CreateAsyncScope();
        var total = await FormatosPruebaDesarrollo.Preparar(scope.ServiceProvider.GetRequiredService<TutoriaDbContext>(), codigo,
            Path.Combine(app.Environment.ContentRootPath, "Data", "semilla-desarrollo.json"), app.Services.GetRequiredService<TimeProvider>());
        Console.WriteLine($"Formularios de práctica creados: {total}. Los envíos anteriores se conservaron.");
    }

    // Ejecución manual. Sin RECORDATORIOS_SIMULAR ni RECORDATORIOS_DESTINO solo envía si Recordatorios__Modo=activo.
    private static async Task EjecutarRecordatorios(WebApplication app, CuentasOptions cuentas)
    {
        ExigirCuentas(cuentas, "Habilita Cuentas__Enabled.");
        var simular = Environment.GetEnvironmentVariable("RECORDATORIOS_SIMULAR") == "true";
        var destinoPrueba = Environment.GetEnvironmentVariable("RECORDATORIOS_DESTINO") is { Length: > 0 } destino ? destino : null;
        var solo = Environment.GetEnvironmentVariable("RECORDATORIOS_SOLO") is { Length: > 0 } tipo ? tipo.Trim().ToLowerInvariant() : null;
        if (!simular && destinoPrueba is null && app.Configuration["Recordatorios:Modo"] != "activo")
            throw new InvalidOperationException("Para enviar de verdad define Recordatorios__Modo=activo (TUTORIA_RECORDATORIOS=activo). Usa RECORDATORIOS_SIMULAR=true para solo contar.");

        await using var scope = app.Services.CreateAsyncScope();
        await SchemaRunner.Apply(scope.ServiceProvider.GetRequiredService<TutoriaDbContext>());
        var resumen = await scope.ServiceProvider.GetRequiredService<RecordatoriosService>().Ejecutar(simular, solo, destinoPrueba, CancellationToken.None);
        foreach (var linea in resumen.Detalle) Console.WriteLine(linea);
        Console.WriteLine($"Cuentas evaluadas: {resumen.Evaluados}. Con pendientes: {resumen.ConPendientes}. Correos {(simular ? "que se enviarían" : "encolados")}: {resumen.Correos}.");
    }

    // Escribe el HTML real de cada aviso, con las imágenes en línea, para revisarlo en un navegador. No envía nada.
    private static async Task EscribirVistaDePlantillas()
    {
        var carpeta = Environment.GetEnvironmentVariable("CORREO_VISTA_DIR") is { Length: > 0 } indicada ? indicada : "vista-correos";
        Directory.CreateDirectory(carpeta);
        foreach (var (asunto, mensaje) in PlantillaCorreo.Ejemplos("https://tutoria.unas.edu.pe/login"))
        {
            var correo = PlantillaCorreo.Renderizar(mensaje, asunto);
            var html = correo.Recursos.Aggregate(correo.Html, (h, r) =>
                h.Replace("cid:" + r.Id + "\"", $"data:{r.TipoMime};base64,{Convert.ToBase64String(r.Datos)}\"", StringComparison.Ordinal));
            await File.WriteAllTextAsync(Path.Combine(carpeta, mensaje.Tipo + ".html"), html);
        }
        Console.WriteLine($"Vista de las plantillas en {carpeta}.");
    }

    // Envía un único mensaje de prueba (o los avisos de ejemplo con --plantillas). Destino por defecto: el propio buzón de servicio. No imprime secretos.
    private static async Task ProbarCorreo(WebApplication app, string[] args)
    {
        var graph = app.Configuration.GetSection("GraphCuentas").Get<GraphCuentaOptions>() ?? new();
        var destino = Environment.GetEnvironmentVariable("CORREO_PRUEBA_DESTINO") is { Length: > 0 } indicado ? indicado : graph.Remitente;
        await using var scope = app.Services.CreateAsyncScope();
        var sender = scope.ServiceProvider.GetRequiredService<ICorreoCuentaSender>();

        if (Tiene(args, "--plantillas"))
        {
            await EnviarPlantillasDeEjemplo(app, sender, destino);
            Console.WriteLine($"Ejemplos de la plantilla enviados a {destino} con {sender.GetType().Name}.");
            return;
        }

        const string textoPrueba = "Mensaje de prueba del sistema Tutoría UNAS. Confirma que el envío por Microsoft Graph funciona. No requiere respuesta.";
        const string asuntoPrueba = "Prueba de configuración · Tutoría UNAS";
        var prueba = new MensajeCorreo("prueba", null, textoPrueba, Nota: "Si recibiste este mensaje, el envío de correos de Tutoría UNAS funciona.");
        await sender.Enviar(destino, asuntoPrueba, textoPrueba, PlantillaCorreo.Renderizar(prueba, asuntoPrueba), CancellationToken.None);
        Console.WriteLine($"Correo de prueba enviado a {destino} con {sender.GetType().Name}.");
    }

    // Un ejemplo ficticio de cada aviso con la plantilla Postal, para revisarlos en un buzón real.
    // CORREO_PRUEBA_TIPOS=verificacion,recuperacion envía solo esos avisos.
    private static async Task EnviarPlantillasDeEjemplo(WebApplication app, ICorreoCuentaSender sender, string destino)
    {
        var url = app.Configuration["Cuentas:UrlAcceso"] ?? "";
        var tipos = Environment.GetEnvironmentVariable("CORREO_PRUEBA_TIPOS")?.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        foreach (var (asunto, mensaje) in PlantillaCorreo.Ejemplos(url).Where(e => tipos is not { Length: > 0 } || tipos.Contains(e.Mensaje.Tipo)))
            await sender.Enviar(destino, "[Ejemplo] " + asunto, mensaje.Texto, PlantillaCorreo.Renderizar(mensaje, asunto), CancellationToken.None);
    }

    // Alta administrativa de una cuenta ya verificada (sin correo). Para instalaciones sin SMTP.
    private static async Task CrearCuenta(WebApplication app, CuentasOptions cuentas)
    {
        ExigirCuentas(cuentas, "Habilita Cuentas__Enabled para crear cuentas.");
        await using var scope = app.Services.CreateAsyncScope();
        await SchemaRunner.Apply(scope.ServiceProvider.GetRequiredService<TutoriaDbContext>());
        await BootstrapProduccion.CrearCuenta(scope.ServiceProvider, app.Configuration);
    }

    private static async Task CrearCuentasDePrueba(WebApplication app, CuentasOptions cuentas)
    {
        ExigirCuentas(cuentas, "Habilita Cuentas__Enabled para crear cuentas.");
        await using var scope = app.Services.CreateAsyncScope();
        await SchemaRunner.Apply(scope.ServiceProvider.GetRequiredService<TutoriaDbContext>());
        await BootstrapProduccion.CrearCuentasPrueba(scope.ServiceProvider, app.Configuration);
    }

    /// <returns>Verdadero si el comando pedido no debe dejar el servidor en marcha (<c>--bootstrap</c> o <c>--migrate</c>).</returns>
    private static async Task<bool> MigrarYSembrar(WebApplication app, string[] args, CuentasOptions cuentas)
    {
        var bootstrap = Tiene(args, "--bootstrap");
        var migrar = Tiene(args, "--migrate");
        var migraEnDesarrollo = app.Environment.IsDevelopment() && app.Configuration.GetValue<bool>("Tutoria:ApplyMigrations");
        if (!bootstrap && !migrar && !migraEnDesarrollo) return false;

        await using var scope = app.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<TutoriaDbContext>();
        await SchemaRunner.Apply(db);
        if (bootstrap)
        {
            // Instalación real: estructura académica + primer administrador, sin datos ficticios.
            ExigirCuentas(cuentas, "Habilita Cuentas__Enabled para crear el administrador.");
            await BootstrapProduccion.Ejecutar(scope.ServiceProvider, Path.Combine(app.Environment.ContentRootPath, "Data", "semilla-sistema.json"), app.Configuration);
            return true;
        }
        if (app.Configuration.GetValue<bool>("Tutoria:SeedDemo"))
        {
            if (!app.Environment.IsDevelopment()) throw new InvalidOperationException("No se permite cargar datos ficticios fuera de Development.");
            await SemillaDesarrollo.Cargar(db, Path.Combine(app.Environment.ContentRootPath, "Data", "semilla-desarrollo.json"), app.Services.GetRequiredService<TimeProvider>());
        }
        return migrar;
    }
}
