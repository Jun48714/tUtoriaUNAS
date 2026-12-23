using System.Text.Json.Serialization;

namespace TutoriaUNAS.Api.DTOs;

public sealed record CampoBienestarDto(string Id, string Grupo, string Etiqueta, string RutaPorDefecto, string Ruta);
public sealed record ConexionBienestarDto(bool Activa, string Url, string Encabezado, bool TieneClave, CampoBienestarDto[] Campos,
    string? Prueba, DateTimeOffset? Actualizado, int Version);

/// <summary>Una clave vacía conserva la que ya está guardada.</summary>
public sealed record ConexionBienestarInput([property: JsonRequired] bool Activa, string? Url, string? Encabezado, string? Clave, Dictionary<string, string>? Campos,
    string? Prueba, [property: JsonRequired] int Version);
public sealed record ConsultaBienestarInput(string? Tipo, string? Valor);
public sealed record PruebaBienestarInput(ConexionBienestarInput Conexion, ConsultaBienestarInput Consulta);

public sealed record EstudianteBienestarDto(string? Nombre, string? Dni, string? Codigo, string? Escuela, string? Celular, string? Direccion, string? HistorialAl);
public sealed record PostulacionBienestarDto(string? Convocatoria, string? Fecha, string? Estado);
public sealed record UsoComedorDto(string? Ciclo, string? Registro, string? PrimeraComida, string? UltimaComida, string? Retiro, string? Condicion);
public sealed record AtencionBienestarDto(string Area, string Etiqueta, int? Total);

/// <summary>Una lista o un total nulo significa que la API no envió ese dato; una lista vacía, que no hay registros.</summary>
public sealed record HistorialBienestarDto(string Origen, EstudianteBienestarDto Estudiante,
    PostulacionBienestarDto[]? Comedor, UsoComedorDto[]? UsosComedor, PostulacionBienestarDto[]? Residencia, PostulacionBienestarDto[]? BolsaTrabajo,
    AtencionBienestarDto[] Atenciones);
public sealed record PruebaBienestarDto(HistorialBienestarDto Historial, string[] Faltantes, string[] CamposRecibidos);
