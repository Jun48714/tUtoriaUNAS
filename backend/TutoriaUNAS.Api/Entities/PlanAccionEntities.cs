namespace TutoriaUNAS.Api.Entities;

/// <summary>Textos del Plan de Acción Tutorial que la Comisión ajustó; lo demás se arma con los datos vigentes.</summary>
public sealed class PlanAccionTutorialEntity
{
    public string EscuelaId { get; set; } = "";
    public int Anio { get; set; }
    public string TextosJson { get; set; } = "{}";
    public DateTimeOffset Actualizado { get; set; }
    public string ActualizadoPor { get; set; } = "";
    public int Version { get; set; } = 1;
}

/// <summary>Horario de atención y DNI que cada tutor registra para el cuadro de docentes tutores del plan.</summary>
public sealed class AportePlanTutorEntity
{
    public string TutorId { get; set; } = "";
    public int Anio { get; set; }
    public string Dni { get; set; } = "";
    public int HorasSemanales { get; set; }
    public string Dia { get; set; } = "";
    public string HoraInicio { get; set; } = "";
    public string HoraFin { get; set; } = "";
    public string Lugar { get; set; } = "";
    public DateTimeOffset Actualizado { get; set; }
    public int Version { get; set; } = 1;
}
