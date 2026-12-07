using TutoriaUNAS.Api.DTOs;

namespace TutoriaUNAS.Api.Services;

public interface IAgendaService
{
    Task<DisponibilidadTutoriaDto> Disponibilidad(ConsultarDisponibilidadDto request, CancellationToken ct);
    Task<SesionDto> Programar(ProgramarSesionDto request, CancellationToken ct);
    Task<SesionDto> Asistencia(string id, RegistrarAsistenciaDto request, CancellationToken ct);
    Task<EvidenciaAsistenciaDto> Evidencia(string id, CancellationToken ct);
    Task<object> CambiarEstado(string id, EstadoSesionInput r, CancellationToken ct);
}
