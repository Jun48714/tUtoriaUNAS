using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using TutoriaUNAS.Api.DTOs;

namespace TutoriaUNAS.Api.Domain;

/// <summary>Traduce la respuesta de la API de Bienestar al historial del portal según una correspondencia de campos editable.</summary>
public static partial class HistorialBienestar
{
    private const int MaximoRegistros = 200;
    private const string GrupoAtenciones = "Atenciones (total o lista)";

    public static readonly CampoBienestarDto[] Campos =
    [
        Campo("nombre", "Estudiante", "Nombre completo", "estudiante.nombre"),
        Campo("dni", "Estudiante", "DNI", "estudiante.dni"),
        Campo("codigo", "Estudiante", "Código", "estudiante.codigo"),
        Campo("escuela", "Estudiante", "Escuela", "estudiante.escuela"),
        Campo("celular", "Estudiante", "Celular", "estudiante.celular"),
        Campo("direccion", "Estudiante", "Dirección", "estudiante.direccion"),
        Campo("historialAl", "Estudiante", "Fecha del historial", "estudiante.historialAl"),
        Campo("comedorPostulaciones", "Listas", "Postulaciones al comedor", "comedor.postulaciones"),
        Campo("comedorUsos", "Listas", "Uso del comedor", "comedor.usos"),
        Campo("residenciaPostulaciones", "Listas", "Postulaciones a residencia", "residencia.postulaciones"),
        Campo("bolsaPostulaciones", "Listas", "Postulaciones a bolsa de trabajo", "bolsaTrabajo.postulaciones"),
        Campo("postulacionConvocatoria", "Dentro de cada postulación", "Convocatoria", "convocatoria"),
        Campo("postulacionFecha", "Dentro de cada postulación", "Fecha", "fecha"),
        Campo("postulacionEstado", "Dentro de cada postulación", "Estado", "estado"),
        Campo("usoCiclo", "Dentro de cada uso del comedor", "Ciclo", "ciclo"),
        Campo("usoRegistro", "Dentro de cada uso del comedor", "Registro", "registro"),
        Campo("usoPrimera", "Dentro de cada uso del comedor", "Primera comida", "primeraComida"),
        Campo("usoUltima", "Dentro de cada uso del comedor", "Última comida", "ultimaComida"),
        Campo("usoRetiro", "Dentro de cada uso del comedor", "Retiro", "retiro"),
        Campo("usoCondicion", "Dentro de cada uso del comedor", "Condición", "condicion"),
        Campo("medicina", GrupoAtenciones, "Medicina", "atenciones.medicina"),
        Campo("enfermeria", GrupoAtenciones, "Enfermería", "atenciones.enfermeria"),
        Campo("odontologia", GrupoAtenciones, "Odontología", "atenciones.odontologia"),
        Campo("psicopedagogia", GrupoAtenciones, "Psicopedagogía", "atenciones.psicopedagogia"),
        Campo("asistenciaSocial", GrupoAtenciones, "Asistencia Social", "atenciones.asistenciaSocial"),
    ];

    private static CampoBienestarDto Campo(string id, string grupo, string etiqueta, string ruta) => new(id, grupo, etiqueta, ruta, ruta);

    [GeneratedRegex(@"^\d{8}$", RegexOptions.CultureInvariant)]
    private static partial Regex Dni();
    [GeneratedRegex("^[0-9A-Za-z]{4,20}$", RegexOptions.CultureInvariant)]
    private static partial Regex Codigo();

    public static (string Tipo, string Valor) ValidarConsulta(ConsultaBienestarInput? consulta)
    {
        var tipo = consulta?.Tipo ?? "";
        var valor = (consulta?.Valor ?? "").Trim();
        TutoriaError.Exigir(tipo is "dni" or "codigo", "Elige si buscas por DNI o por código.");
        TutoriaError.Exigir(tipo != "dni" || Dni().IsMatch(valor), "El DNI debe tener 8 dígitos.");
        TutoriaError.Exigir(tipo != "codigo" || Codigo().IsMatch(valor), "Ingresa un código universitario válido.");
        return (tipo, valor);
    }

    /// <summary>Solo se consulta por HTTPS a servidores de la UNAS; así la clave y los DNI no salen de la universidad.</summary>
    public static Uri? Direccion(string plantilla, string tipo, string valor, bool permitirLocal)
    {
        if (!plantilla.Contains("{valor}", StringComparison.Ordinal)) return null;
        var texto = plantilla.Replace("{tipo}", tipo, StringComparison.Ordinal).Replace("{valor}", valor, StringComparison.Ordinal);
        if (!Uri.TryCreate(texto, UriKind.Absolute, out var uri) || uri.UserInfo.Length > 0) return null;
        var institucional = uri.Scheme == Uri.UriSchemeHttps &&
            (uri.Host == "unas.edu.pe" || uri.Host.EndsWith(".unas.edu.pe", StringComparison.Ordinal));
        var local = permitirLocal && uri.IsLoopback && (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps);
        return institucional || local ? uri : null;
    }

    public static (HistorialBienestarDto Historial, string[] Faltantes) Interpretar(JsonElement raiz, IReadOnlyDictionary<string, string> rutas, string origen)
    {
        var consultados = new HashSet<string>(StringComparer.Ordinal);
        var recibidos = new HashSet<string>(StringComparer.Ordinal);

        JsonElement? Buscar(JsonElement desde, string campo)
        {
            consultados.Add(campo);
            var hallado = Seguir(desde, rutas.GetValueOrDefault(campo, ""));
            if (hallado is not null) recibidos.Add(campo);
            return hallado;
        }
        string? Dato(JsonElement desde, string campo) => Texto(Buscar(desde, campo));
        string? Fecha(JsonElement desde, string campo) => FechaIso(Dato(desde, campo));
        T[]? Lista<T>(string campo, Func<JsonElement, T> leer) =>
            Buscar(raiz, campo) is { ValueKind: JsonValueKind.Array } lista ? [.. lista.EnumerateArray().Take(MaximoRegistros).Select(leer)] : null;
        PostulacionBienestarDto Postulacion(JsonElement p) =>
            new(Dato(p, "postulacionConvocatoria"), Fecha(p, "postulacionFecha"), Dato(p, "postulacionEstado"));

        var historial = new HistorialBienestarDto(
            origen,
            new(Dato(raiz, "nombre"), Dato(raiz, "dni"), Dato(raiz, "codigo"), Dato(raiz, "escuela"), Dato(raiz, "celular"),
                Dato(raiz, "direccion"), Fecha(raiz, "historialAl")),
            Lista("comedorPostulaciones", Postulacion),
            Lista("comedorUsos", u => new UsoComedorDto(Dato(u, "usoCiclo"), Fecha(u, "usoRegistro"), Fecha(u, "usoPrimera"),
                Fecha(u, "usoUltima"), Fecha(u, "usoRetiro"), Dato(u, "usoCondicion"))),
            Lista("residenciaPostulaciones", Postulacion),
            Lista("bolsaPostulaciones", Postulacion),
            [.. Campos.Where(c => c.Grupo == GrupoAtenciones).Select(c => new AtencionBienestarDto(c.Id, c.Etiqueta, Total(Buscar(raiz, c.Id))))]);
        var faltantes = Campos.Where(c => consultados.Contains(c.Id) && !recibidos.Contains(c.Id)).Select(c => $"{c.Grupo}: {c.Etiqueta}").ToArray();
        return (historial, faltantes);
    }

    /// <summary>Nombres que trae la respuesta, sin sus valores. Dentro de una lista son relativos a cada elemento.</summary>
    public static string[] CamposRecibidos(JsonElement raiz)
    {
        var rutas = new SortedSet<string>(StringComparer.Ordinal);
        void Recorrer(JsonElement elemento, string prefijo)
        {
            if (elemento.ValueKind == JsonValueKind.Array)
            {
                if (elemento.GetArrayLength() > 0) Recorrer(elemento[0], "");
                return;
            }
            if (elemento.ValueKind != JsonValueKind.Object) return;
            foreach (var propiedad in elemento.EnumerateObject())
            {
                if (rutas.Count >= MaximoRegistros) return;
                var ruta = prefijo.Length == 0 ? propiedad.Name : $"{prefijo}.{propiedad.Name}";
                rutas.Add(ruta);
                Recorrer(propiedad.Value, ruta);
            }
        }
        Recorrer(raiz, "");
        return [.. rutas];
    }

    private static JsonElement? Seguir(JsonElement elemento, string ruta)
    {
        if (ruta.Length == 0) return null;
        foreach (var parte in ruta.Split('.'))
        {
            if (elemento.ValueKind == JsonValueKind.Object && elemento.TryGetProperty(parte, out var hijo)) elemento = hijo;
            else if (elemento.ValueKind == JsonValueKind.Array && int.TryParse(parte, NumberStyles.None, CultureInfo.InvariantCulture, out var indice)
                && indice < elemento.GetArrayLength()) elemento = elemento[indice];
            else return null;
        }
        return elemento;
    }

    private static string? Texto(JsonElement? valor)
    {
        var texto = valor switch
        {
            { ValueKind: JsonValueKind.String } v => v.GetString()!.Trim(),
            { ValueKind: JsonValueKind.Number } v => v.GetRawText(),
            _ => "",
        };
        return texto.Length == 0 ? null : texto[..Math.Min(texto.Length, 300)];
    }

    private static string? FechaIso(string? texto)
    {
        if (texto is null) return null;
        var dia = texto.Split('T', ' ')[0];
        return DateOnly.TryParseExact(dia, ["yyyy-MM-dd", "dd/MM/yyyy", "d/M/yyyy"], CultureInfo.InvariantCulture, DateTimeStyles.None, out var fecha)
            ? fecha.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) : texto;
    }

    private static int? Total(JsonElement? valor) => valor switch
    {
        { ValueKind: JsonValueKind.Array } lista => lista.GetArrayLength(),
        { } v when int.TryParse(Texto(v), NumberStyles.None, CultureInfo.InvariantCulture, out var total) => total,
        _ => null,
    };
}
