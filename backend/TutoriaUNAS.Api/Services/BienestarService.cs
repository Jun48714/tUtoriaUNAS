using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using TutoriaUNAS.Api.Data;
using TutoriaUNAS.Api.Domain;
using TutoriaUNAS.Api.DTOs;
using TutoriaUNAS.Api.Entities;

namespace TutoriaUNAS.Api.Services;

/// <summary>Consulta el historial del estudiante en la API de Bienestar o, mientras no está activa, en la respuesta de prueba guardada.</summary>
public sealed partial class BienestarService(TutoriaDbContext db, ITutoriaContext context, IHttpClientFactory httpFactory,
    IDataProtectionProvider protection, IHostEnvironment entorno) : IBienestarService
{
    public const string ClienteHttp = "bienestar";
    private const string Area = "bienestar";
    private const int MaximoPrueba = 200_000;
    private readonly IDataProtector protector = protection.CreateProtector("Tutoria.Bienestar.Clave.v1");

    [GeneratedRegex("^[A-Za-z0-9-]{1,60}$", RegexOptions.CultureInvariant)]
    private static partial Regex NombreEncabezado();

    public async Task<ConexionBienestarDto> Conexion(CancellationToken ct)
    {
        await ExigirAdmin(ct);
        return ToDto(await Guardada(ct));
    }

    public async Task<ConexionBienestarDto> Guardar(ConexionBienestarInput input, CancellationToken ct)
    {
        var actor = await ExigirAdmin(ct);
        await using var tx = await context.Transaccion(actor, ct, "conexion:" + Area);
        var entidad = await Guardada(ct);
        TutoriaContext.Version(input.Version, entidad?.Version ?? 0);
        var validada = Validar(input, entidad);
        if (entidad is null)
        {
            entidad = new() { Area = Area };
            db.ConexionesExternas.Add(entidad);
        }

        entidad.Activa = input.Activa;
        entidad.Url = validada.Url;
        entidad.Encabezado = validada.Encabezado;
        entidad.ClaveProtegida = validada.Clave is null ? null : protector.Protect(validada.Clave);
        entidad.CamposJson = JsonDatos.Serializar(validada.Rutas);
        entidad.PruebaJson = validada.Prueba;
        entidad.Actualizado = context.Ahora;
        entidad.ActualizadoPor = actor.Usuario.Id;
        entidad.Version++;
        context.Auditar(actor, "configurar-bienestar", Area, entidad.Version);
        await db.SaveChangesAsync(ct);
        await tx.CommitAsync(ct);
        return ToDto(entidad);
    }

    public async Task<PruebaBienestarDto> Probar(PruebaBienestarInput input, CancellationToken ct)
    {
        await ExigirAdmin(ct);
        var consulta = HistorialBienestar.ValidarConsulta(input.Consulta);
        var conexion = Validar(input.Conexion with { Activa = true }, await Guardada(ct));
        using var respuesta = await Traer(conexion, consulta.Tipo, consulta.Valor, ct);
        var (historial, faltantes) = HistorialBienestar.Interpretar(respuesta.RootElement, conexion.Rutas, "api");
        return new(historial, faltantes, HistorialBienestar.CamposRecibidos(respuesta.RootElement));
    }

    public async Task<HistorialBienestarDto> Consultar(ConsultaBienestarInput input, CancellationToken ct)
    {
        var actor = await ExigirAdmin(ct);
        var (tipo, valor) = HistorialBienestar.ValidarConsulta(input);
        var entidad = await Guardada(ct);
        if (entidad is not { Activa: true })
        {
            TutoriaError.Exigir(entidad?.PruebaJson is not null, "Todavía no hay una API activa ni datos de prueba cargados.", 409);
            // La prueba usa siempre los nombres del portal: configurar los de la API no debe dejarla ilegible.
            var prueba = HistorialBienestar.Interpretar(JsonDatos.Elemento(entidad!.PruebaJson!), Rutas(null), "prueba").Historial;
            TutoriaError.Exigir(Corresponde(prueba, tipo, valor) == true, "Los datos de prueba no incluyen a ese estudiante.", 404);
            return prueba;
        }

        var rutas = Rutas(entidad);
        using var respuesta = await Traer(new(entidad.Url, entidad.Encabezado, Descifrar(entidad), rutas, null), tipo, valor, ct);
        var historial = HistorialBienestar.Interpretar(respuesta.RootElement, rutas, "api").Historial;
        TutoriaError.Exigir(historial.Estudiante.Nombre is not null,
            "La respuesta de Bienestar no trae el nombre del estudiante. Revisa la correspondencia de campos.", 502);
        TutoriaError.Exigir(Corresponde(historial, tipo, valor) != false, "Bienestar respondió con los datos de otro estudiante.", 502);
        context.Auditar(actor, "consultar-bienestar", historial.Estudiante.Codigo ?? "sin-codigo", entidad.Version);
        await db.SaveChangesAsync(ct);
        return historial;
    }

    private sealed record ConexionValidada(string Url, string Encabezado, string? Clave, Dictionary<string, string> Rutas, string? Prueba);

    private ConexionValidada Validar(ConexionBienestarInput input, ConexionExternaEntity? guardada)
    {
        var url = (input.Url ?? "").Trim();
        var encabezado = string.IsNullOrWhiteSpace(input.Encabezado) ? "Authorization" : input.Encabezado.Trim();
        var clave = string.IsNullOrWhiteSpace(input.Clave) ? null : input.Clave.Trim();
        var prueba = string.IsNullOrWhiteSpace(input.Prueba) ? null : input.Prueba.Trim();
        var destino = url.Length is > 0 and <= 500 ? Direccion(url, "dni", "00000000") : null;

        var errores = new Dictionary<string, string[]>();
        if ((input.Activa || url.Length > 0) && destino is null)
            errores["url"] = ["Usa una dirección https de unas.edu.pe que incluya {valor}."];
        if (!NombreEncabezado().IsMatch(encabezado)) errores["encabezado"] = ["Escribe solo el nombre del encabezado, por ejemplo Authorization."];
        if (clave is not null && (clave.Length > 4000 || clave.Any(char.IsControl))) errores["clave"] = ["La clave no puede tener saltos de línea."];
        if (input.Campos?.Values.Any(r => r is null || r.Trim().Length > 120) == true) errores["campos"] = ["Cada campo admite hasta 120 caracteres."];
        if (prueba is not null && !EsObjetoJson(prueba)) errores["prueba"] = ["Pega la respuesta completa de un estudiante en formato JSON."];

        // La clave guardada solo se reutiliza con el mismo servidor.
        if (clave is null && guardada?.ClaveProtegida is not null && destino is not null)
        {
            if (Direccion(guardada.Url, "dni", "00000000")?.Authority == destino.Authority) clave = Descifrar(guardada);
            else errores["clave"] = ["Cambiaste de servidor: vuelve a escribir la clave."];
        }
        else if (clave is null && destino is null && guardada?.ClaveProtegida is not null) clave = Descifrar(guardada);
        if (errores.Count > 0) throw new TutoriaError(400, "Revisa los datos de la conexión.", errores);

        var rutas = HistorialBienestar.Campos.ToDictionary(c => c.Id, c => input.Campos?.GetValueOrDefault(c.Id, c.RutaPorDefecto).Trim() ?? c.RutaPorDefecto);
        return new(url, encabezado, clave, rutas, prueba);
    }

    private static bool EsObjetoJson(string texto)
    {
        if (texto.Length > MaximoPrueba) return false;
        try
        {
            using var json = JsonDocument.Parse(texto);
            return json.RootElement.ValueKind == JsonValueKind.Object;
        }
        catch (JsonException)
        {
            return false;
        }
    }

    private async Task<JsonDocument> Traer(ConexionValidada conexion, string tipo, string valor, CancellationToken ct)
    {
        var uri = Direccion(conexion.Url, tipo, valor);
        TutoriaError.Exigir(uri is not null, "La dirección de la API no es válida. Revisa la conexión.", 409);
        using var solicitud = new HttpRequestMessage(HttpMethod.Get, uri);
        solicitud.Headers.Accept.Add(new("application/json"));
        if (conexion.Clave is not null)
            TutoriaError.Exigir(solicitud.Headers.TryAddWithoutValidation(conexion.Encabezado, conexion.Clave), "El encabezado de la clave no es válido.");
        try
        {
            using var respuesta = await httpFactory.CreateClient(ClienteHttp).SendAsync(solicitud, ct);
            TutoriaError.Exigir(respuesta.StatusCode != HttpStatusCode.NotFound, "Bienestar no tiene historial para ese DNI o código.", 404);
            TutoriaError.Exigir(respuesta.StatusCode is not (HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden), "Bienestar rechazó la clave de acceso.", 502);
            TutoriaError.Exigir(respuesta.IsSuccessStatusCode, $"La API de Bienestar respondió con el código {(int)respuesta.StatusCode}.", 502);
            return await JsonDocument.ParseAsync(await respuesta.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
        }
        catch (JsonException)
        {
            throw new TutoriaError(502, "La API de Bienestar no respondió en formato JSON.");
        }
        catch (HttpRequestException)
        {
            throw new TutoriaError(502, "No se pudo conectar con la API de Bienestar.");
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw new TutoriaError(504, "La API de Bienestar tardó demasiado en responder.");
        }
    }

    private async Task<ActorTutoria> ExigirAdmin(CancellationToken ct)
    {
        var actor = await context.Actor(ct);
        TutoriaError.Exigir(actor.AdminInstitucional, "Solo la administración institucional puede usar los datos de Bienestar.", 403);
        return actor;
    }

    private Task<ConexionExternaEntity?> Guardada(CancellationToken ct) => db.ConexionesExternas.SingleOrDefaultAsync(c => c.Area == Area, ct);

    private Uri? Direccion(string plantilla, string tipo, string valor) => HistorialBienestar.Direccion(plantilla, tipo, valor, entorno.IsDevelopment());

    private string? Descifrar(ConexionExternaEntity entidad)
    {
        if (entidad.ClaveProtegida is null) return null;
        try
        {
            return protector.Unprotect(entidad.ClaveProtegida);
        }
        catch (CryptographicException)
        {
            throw new TutoriaError(409, "La clave guardada ya no se puede leer. Escríbela de nuevo en la conexión.");
        }
    }

    /// <summary>Nulo cuando la respuesta no trae el dato buscado y no se puede comparar.</summary>
    private static bool? Corresponde(HistorialBienestarDto historial, string tipo, string valor)
    {
        var recibido = tipo == "dni" ? historial.Estudiante.Dni : historial.Estudiante.Codigo;
        return recibido is null ? null : string.Equals(recibido, valor, StringComparison.OrdinalIgnoreCase);
    }

    private static Dictionary<string, string> Rutas(ConexionExternaEntity? entidad)
    {
        var guardadas = entidad is null ? [] : JsonDatos.Leer<Dictionary<string, string>>(entidad.CamposJson);
        return HistorialBienestar.Campos.ToDictionary(c => c.Id, c => guardadas.GetValueOrDefault(c.Id, c.RutaPorDefecto));
    }

    private static ConexionBienestarDto ToDto(ConexionExternaEntity? e)
    {
        var rutas = Rutas(e);
        return new(e?.Activa ?? false, e?.Url ?? "", e?.Encabezado ?? "Authorization", e?.ClaveProtegida is not null,
            [.. HistorialBienestar.Campos.Select(c => c with { Ruta = rutas[c.Id] })], e?.PruebaJson, e?.Actualizado, e?.Version ?? 0);
    }
}
