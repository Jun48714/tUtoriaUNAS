using System.Text.Json;
using TutoriaUNAS.Api.DTOs;

namespace TutoriaUNAS.Api.Services;

public interface IEditorFormatosService
{
    Task<EditorFormatoDto> Leer(string codigo, CancellationToken ct);
    Task<EditorFormatoDto> Guardar(string codigo, GuardarFormatoInput input, CancellationToken ct);
    Task<EditorFormatoDto> Publicar(string codigo, PublicarFormatoInput input, CancellationToken ct);
    Task<JsonElement> Version(string codigo, int revision, CancellationToken ct);
}
