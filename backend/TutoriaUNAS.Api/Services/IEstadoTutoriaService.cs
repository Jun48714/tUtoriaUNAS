using TutoriaUNAS.Api.DTOs;

namespace TutoriaUNAS.Api.Services;

public interface IEstadoTutoriaService
{
    Task<EstadoTutoriaDto> Obtener(CancellationToken ct, bool inicioInstitucional = false);
    Task CambiarMomento(CambiarMomentoDto request, CancellationToken ct);
    Task Asignar(AsignarTutorDto request, CancellationToken ct);
}
