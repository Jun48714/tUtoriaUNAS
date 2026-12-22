namespace TutoriaUNAS.Api.Entities;

/// <summary>
/// Configuración institucional o por escuela de las Constancias de Cumplimiento de Tutoría.
/// Permite actualizar año oficial, decenio, autoridades firmantes y logo derecho sin modificar código.
/// </summary>
public sealed class PlantillaConstanciaEntity
{
    public string Ambito { get; set; } = "";
    public string Decenio { get; set; } = "";
    public string NombreAnio { get; set; } = "";
    public string Resolucion { get; set; } = "";
    public string CiudadEmision { get; set; } = "";
    public string CargoSuscribe { get; set; } = "";
    public string TextoActividadesBase { get; set; } = "";
    public string? LogoDerechoUrl { get; set; }
    public string FirmantesJson { get; set; } = "[]";
    public DateTimeOffset Actualizado { get; set; }
    public string ActualizadoPor { get; set; } = "";
    public int Version { get; set; } = 1;
}

/// <summary>
/// Registro inmutable de una Constancia de Cumplimiento de Actividades de Tutoría emitida tras aprobarse el F02.
/// </summary>
public sealed class ConstanciaTutoriaEntity
{
    public string Id { get; set; } = "";
    public string CodigoVerificacion { get; set; } = "";
    public string NumeroConstancia { get; set; } = "";
    public int Correlativo { get; set; }
    public int Anio { get; set; }
    public string SemestreId { get; set; } = "";
    public string EscuelaId { get; set; } = "";
    public string FacultadId { get; set; } = "";
    public string TutorId { get; set; } = "";
    public string InformeId { get; set; } = "";
    public string NumeroOficio { get; set; } = "";
    public string ActividadesAcreditadas { get; set; } = "";
    public string TratamientoDocente { get; set; } = "";
    public string Estado { get; set; } = "vigente";
    public string? MotivoAnulacion { get; set; }
    public string InstantaneaJson { get; set; } = "{}";
    public string FechaEmision { get; set; } = "";
    public string EmitidoPor { get; set; } = "";
    public DateTimeOffset EmitidoEn { get; set; }
    public string? AnuladoPor { get; set; }
    public DateTimeOffset? AnuladoEn { get; set; }
    public int Version { get; set; } = 1;
}
