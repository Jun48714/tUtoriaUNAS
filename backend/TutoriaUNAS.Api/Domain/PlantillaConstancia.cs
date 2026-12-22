using System.Globalization;
using System.Text;
using TutoriaUNAS.Api.DTOs;

namespace TutoriaUNAS.Api.Domain;

/// <summary>
/// Valores base parametrizables para la Constancia de Cumplimiento de Actividades de Tutoría.
/// Ningún nombre personal se codifica aquí: las autoridades firmantes se configuran en base de datos
/// desde el módulo de Coordinación.
/// </summary>
public static class PlantillaConstancia
{
    public const string AmbitoInstitucional = "INSTITUCIONAL";
    public const string Institucion = "UNIVERSIDAD NACIONAL AGRARIA DE LA SELVA";
    public const string DecenioBase = "Decenio de la igualdad de oportunidades para mujeres y hombres";
    public const string NombreAnioBase = "Año de la esperanza y fortalecimiento de la democracia";
    public const string ResolucionBase = "Resolución N.° 500-2022-CU-R-UNAS";
    public const string CiudadBase = "Tingo María";
    public const string CargoSuscribeBase = "DECANO DE LA {FACULTAD} DE LA UNIVERSIDAD NACIONAL AGRARIA DE LA SELVA";
    public const string TextoActividadesBase = "Actividades de tutoría individual y grupal";

    public static FirmanteConstanciaDto[] FirmantesBase() =>
    [
        new(1, "", "Vicerrector Académico – UNAS", null, "digital"),
        new(2, "", "Decano de la Facultad", null, "sello"),
        new(3, "", "Presidente(a) de la Comisión Permanente de Tutoría", null, "sello"),
    ];

    public static PlantillaConstanciaDto PorDefecto(string ambito, bool heredada = true) => new(
        ambito,
        DecenioBase,
        NombreAnioBase,
        ResolucionBase,
        CiudadBase,
        CargoSuscribeBase,
        TextoActividadesBase,
        null,
        FirmantesBase(),
        0,
        null,
        heredada);

    public static string ResolverTokens(string texto, string facultadNombre, string escuelaNombre) =>
        texto
            .Replace("{FACULTAD}", facultadNombre.ToUpper(CultureInfo.GetCultureInfo("es-PE")), StringComparison.OrdinalIgnoreCase)
            .Replace("{ESCUELA}", escuelaNombre.ToUpper(CultureInfo.GetCultureInfo("es-PE")), StringComparison.OrdinalIgnoreCase);

    public static string SiglaEscuela(string? abreviatura, string escuelaId)
    {
        var limpia = LimpiarSigla(abreviatura);
        if (limpia.Length == 0) limpia = LimpiarSigla(escuelaId.Replace("E-", "", StringComparison.OrdinalIgnoreCase));
        if (limpia.Length == 0) limpia = "EP";
        return limpia.StartsWith("EP", StringComparison.Ordinal) ? limpia : "EP" + limpia;
    }

    public static string SiglaFacultad(string? abreviatura, string facultadNombre)
    {
        var limpia = LimpiarSigla(abreviatura);
        if (limpia.Length > 0) return limpia;
        var iniciales = string.Concat(
            facultadNombre
                .Split([' ', '-', '/'], StringSplitOptions.RemoveEmptyEntries)
                .Where(p => p.Length > 2 && !p.Equals("del", StringComparison.OrdinalIgnoreCase) && !p.Equals("las", StringComparison.OrdinalIgnoreCase) && !p.Equals("los", StringComparison.OrdinalIgnoreCase))
                .Select(p => char.ToUpperInvariant(p[0])));
        return iniciales.Length >= 2 ? iniciales[..Math.Min(6, iniciales.Length)] : "FAC";
    }

    public static string NumeroConstancia(int correlativo, int anio, string siglaEscuela, string siglaFacultad) =>
        $"{correlativo:D3}-{anio}-{siglaEscuela}-{siglaFacultad}-UNAS";

    public static bool UrlLogoValida(string? url)
    {
        if (string.IsNullOrWhiteSpace(url)) return true;
        var valor = url.Trim();
        if (valor.Length > 500) return false;
        if (valor.StartsWith("/assets/", StringComparison.Ordinal) && !valor.Contains("..", StringComparison.Ordinal))
            return true;
        return Uri.TryCreate(valor, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps;
    }

    private static string LimpiarSigla(string? texto)
    {
        if (string.IsNullOrWhiteSpace(texto)) return "";
        var normalized = texto.Trim().Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder(normalized.Length);
        foreach (var c in normalized)
        {
            if (CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.NonSpacingMark) continue;
            if (char.IsLetterOrDigit(c)) sb.Append(char.ToUpperInvariant(c));
        }
        return sb.ToString();
    }
}
