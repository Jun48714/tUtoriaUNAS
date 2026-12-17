using System.Text.Json.Serialization;

namespace TutoriaUNAS.Api.DTOs;

/// <summary>Sección narrativa del plan. Las líneas con "- " son viñetas y las que inician con "## " son subtítulos.</summary>
public sealed record SeccionPatDto(string Clave, string Titulo, string Texto, bool Editada);
/// <summary>
/// Fila de los cuadros 01 (semestre I, marzo–julio) y 02 (semestre II, agosto–diciembre). Meses 1–12. Origen: institucional
/// (plantilla), escuela (la programa la Comisión) o tutor (cada docente tutor con sus tutorados; sus meses salen de sus fechas).
/// </summary>
public sealed record ActividadPatDto(string Semestre, string Actividad, string Responsable, string Detalle, int[] Meses, string Origen, string? Clave = null);
public sealed record TutorPatDto(string Id, string Nombre, string Correo, string? Dni, int? HorasSemanales, string? Dia, string? Horario,
    string? Lugar, int Tutorados, bool Completo);
public sealed record TutoradoPatDto(string Codigo, string Nombre, int? Tca, string? Tutor);
public sealed record GrupoTutoradosPatDto(string Titulo, TutoradoPatDto[] Estudiantes);
/// <summary>Responsable: quien puede resolverlo (comision, tutores o coordinacion).</summary>
public sealed record PendientePatDto(string Id, string Titulo, string Detalle, string Responsable, bool Completo, int Avance, int Total);
public sealed record PlanAccionDto(string EscuelaId, string Unidad, string Facultad, int Anio, int Version, string? Actualizado,
    SeccionPatDto[] Secciones, ActividadPatDto[] Actividades, TutorPatDto[] Tutores, GrupoTutoradosPatDto[] Tutorados,
    string Ingresantes, string Riesgo, bool RiesgoEditado, PendientePatDto[] Pendientes, bool PuedeEditar);
public sealed record GuardarTextosPatDto([property: JsonRequired] int Version, Dictionary<string, string> Textos);
/// <summary>Meses (3–12) de cada actividad institucional, por su clave. Deben caer en el semestre de la actividad.</summary>
public sealed record GuardarMesesPatDto([property: JsonRequired] int Version, Dictionary<string, int[]> Meses);
public sealed record AportePatDto(int Anio, string Unidad, string? Dni, int? HorasSemanales, string? Dia, string? HoraInicio,
    string? HoraFin, string? Lugar, int Version, TutoradoPatDto[] Tutorados);
public sealed record GuardarAportePatDto([property: JsonRequired] int Version, string Dni, [property: JsonRequired] int HorasSemanales,
    string Dia, string HoraInicio, string HoraFin, string Lugar);
/// <summary>
/// Aviso que se muestra al ingresar mientras al usuario le falte completar su parte del plan. Actividades: el alcance que
/// puede programar desde el aviso ("tutorados" o "escuela"), o null.
/// </summary>
public sealed record AvisoPatDto(string Id, int Anio, string Titulo, string Descripcion, string Ruta, PendientePatDto[] Pendientes,
    AportePatDto? Aporte, string? Actividades = null);
public sealed record ArchivoDto(string Nombre, string Tipo, byte[] Contenido);
