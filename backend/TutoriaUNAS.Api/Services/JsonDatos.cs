using System.Globalization;
using System.Text.Json;
using TutoriaUNAS.Api.DTOs;
using TutoriaUNAS.Api.Entities;

namespace TutoriaUNAS.Api.Services;

public static class JsonDatos
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web);
    private static readonly TimeZoneInfo Lima = TimeZoneInfo.FindSystemTimeZoneById("America/Lima");

    public static string Serializar<T>(T value) => JsonSerializer.Serialize(value, Options);
    public static T Leer<T>(string value) => JsonSerializer.Deserialize<T>(value, Options)!;
    public static JsonElement Elemento(string value) => Leer<JsonElement>(value);

    public static string Texto(string json, string field) =>
        Elemento(json).TryGetProperty(field, out var v) ? v.GetString() ?? "" : "";

    public static string Fecha(DateTimeOffset value) =>
        TimeZoneInfo.ConvertTime(value, Lima).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    public static InstrumentoDto Dto(InstrumentoEntity d, bool incluirRespuestas = true) => new(
        d.Id, d.Formato, d.SemestreId, d.TutorId, d.EstudianteId, d.SesionId,
        d.Estado, d.Avance, d.Version,
        Fecha(d.Creado), Fecha(d.Actualizado), d.Enviado is { } fecha ? Fecha(fecha) : null,
        d.RevisadoPor,
        Elemento(d.ObservacionesJson),
        false,
        incluirRespuestas ? Leer<Dictionary<string, string>>(d.RespuestasJson) : [],
        d.EscuelaId,
        d.DefinicionJson is null ? null : Elemento(d.DefinicionJson));

    public static SesionDto Dto(SesionEntity s, string? soloEstudiante = null, bool incluirEvidencia = false)
    {
        var asistentes = s.Asistentes
            .Where(a => soloEstudiante is null || a.EstudianteId == soloEstudiante)
            .Select(a => new AsistenteDto(a.EstudianteId, a.Estado, a.HoraRegistro, a.Observacion))
            .ToArray();
        return new(
            s.Id, "TUT-" + s.Id, s.Tipo, s.TutorId, s.SemestreId,
            s.Fecha, s.HoraInicio, s.HoraFin, s.Modalidad, s.Lugar, s.Tema, s.Objetivo, s.Estado,
            asistentes,
            Elemento(s.AcuerdosJson), s.InstrumentoId, null, s.AsistenciaConfirmada, s.Version,
            s.Asistentes.Count,
            s.Asistentes.Count(a => a.Estado is "asistio" or "tarde"),
            s.EscuelaId,
            incluirEvidencia ? s.EvidenciaNombre : null);
    }
}
