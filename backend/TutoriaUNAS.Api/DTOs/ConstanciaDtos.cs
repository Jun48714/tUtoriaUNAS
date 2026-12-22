using System.Text.Json.Serialization;

namespace TutoriaUNAS.Api.DTOs;

/// <summary>Autoridad que suscribe o visa la constancia en el pie del documento.</summary>
public sealed record FirmanteConstanciaDto(
    int Orden,
    string Nombre,
    string Cargo,
    string? Subtitulo = null,
    string TipoFirma = "sello");

/// <summary>Configuración editable de textos, membrete y firmantes para emitir constancias.</summary>
public sealed record PlantillaConstanciaDto(
    string Ambito,
    string Decenio,
    string NombreAnio,
    string Resolucion,
    string CiudadEmision,
    string CargoSuscribe,
    string TextoActividadesBase,
    string? LogoDerechoUrl,
    FirmanteConstanciaDto[] Firmantes,
    int Version,
    string? Actualizado,
    bool Heredada);

public sealed record GuardarPlantillaConstanciaDto(
    [property: JsonRequired] int Version,
    string Decenio,
    string NombreAnio,
    string Resolucion,
    string CiudadEmision,
    string CargoSuscribe,
    string TextoActividadesBase,
    string? LogoDerechoUrl,
    FirmanteConstanciaDto[] Firmantes);

/// <summary>Fotografía exacta del documento emitido para garantizar inmutabilidad histórica.</summary>
public sealed record ConstanciaInstantaneaDto(
    string Institucion,
    string FacultadNombre,
    string FacultadAbreviatura,
    string EscuelaNombre,
    string EscuelaAbreviatura,
    string Decenio,
    string NombreAnio,
    string Resolucion,
    string CiudadEmision,
    string CargoSuscribe,
    string TratamientoDocente,
    string DocenteNombre,
    string DocenteCodigo,
    string SemestreId,
    string NumeroOficio,
    string ActividadesAcreditadas,
    string? LogoDerechoUrl,
    FirmanteConstanciaDto[] Firmantes,
    int SesionesIndividuales,
    int SesionesGrupales,
    int EstudiantesAtendidos,
    string? InformeAprobadoPor,
    string? InformeFechaAprobacion);

/// <summary>Constancia emitida lista para vista previa, impresión PDF y trazabilidad.</summary>
public sealed record ConstanciaDto(
    string Id,
    string CodigoVerificacion,
    string NumeroConstancia,
    int Correlativo,
    int Anio,
    string SemestreId,
    string EscuelaId,
    string FacultadId,
    string TutorId,
    string InformeId,
    string NumeroOficio,
    string ActividadesAcreditadas,
    string TratamientoDocente,
    string Estado,
    string? MotivoAnulacion,
    string FechaEmision,
    string EmitidoPor,
    string? AnuladoPor,
    string? AnuladoEn,
    int Version,
    ConstanciaInstantaneaDto Documento);

/// <summary>Paso verificable del proceso para emitir la constancia de un docente tutor.</summary>
public sealed record RequisitoConstanciaDto(
    string Clave,
    string Titulo,
    bool Cumplido,
    string Estado,
    string Detalle,
    string? AccionRuta = null);

/// <summary>Estado de cumplimiento y requisitos pendientes de un docente tutor en un semestre.</summary>
public sealed record ElegibleConstanciaDto(
    string TutorId,
    string DocenteNombre,
    string DocenteCodigo,
    string Correo,
    string EscuelaId,
    string EscuelaNombre,
    string FacultadNombre,
    string SemestreId,
    int EstudiantesAsignados,
    string? InformeId,
    string EstadoInforme,
    string? InformeEnviado,
    string? InformeRevisadoPor,
    int SesionesIndividuales,
    int SesionesGrupales,
    int EstudiantesAtendidos,
    string EstadoElegibilidad,
    string ActividadesSugeridas,
    string? ConstanciaVigenteId,
    string? NumeroConstancia,
    RequisitoConstanciaDto[] Requisitos,
    string[] Faltantes);

public sealed record PanelConstanciasDto(
    string SemestreId,
    string? EscuelaId,
    PlantillaConstanciaDto Plantilla,
    ElegibleConstanciaDto[] Elegibles,
    ConstanciaDto[] Constancias,
    ElegibleConstanciaDto? MiSeguimiento,
    ConstanciaDto[] MisConstancias,
    bool EsSeguimientoEscuela,
    bool PuedeEmitir,
    bool PuedeConfigurar);

public sealed record EmitirConstanciaDto(
    string TutorId,
    string SemestreId,
    string NumeroOficio,
    string? ActividadesAcreditadas = null,
    string? TratamientoDocente = null);

public sealed record AnularConstanciaDto(
    [property: JsonRequired] int Version,
    string Motivo);

/// <summary>Respuesta pública para la verificación por QR: solo datos del certificado, sin contacto personal.</summary>
public sealed record VerificacionConstanciaDto(
    bool Valida,
    string Estado,
    string NumeroConstancia,
    string CodigoVerificacion,
    string Institucion,
    string FacultadNombre,
    string EscuelaNombre,
    string DocenteNombre,
    string SemestreId,
    string NumeroOficio,
    string ActividadesAcreditadas,
    string FechaEmision,
    string? MotivoAnulacion,
    string? AnuladoEn);
