namespace TutoriaUNAS.Api.Configuration;

/// <summary>Ruta compartida con el worker del host que ejecuta respaldos y restauraciones sin exponer secretos en la API.</summary>
public sealed class RespaldosOptions
{
    public const string SectionName = "Respaldos";
    public string PanelDir { get; set; } = "";
}
