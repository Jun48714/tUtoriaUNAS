using TutoriaUNAS.Api.DTOs;

namespace TutoriaUNAS.Api.Services.Accounts;

public interface ICuentasAdminService
{
    Task<object[]> Listar(CancellationToken ct);
    Task<object[]> Candidatos(string rol, string buscar, CancellationToken ct);
    Task<CuentaCreadaDto> Crear(CrearCuentaInput input, CancellationToken ct);
    Task<CuentaCreadaDto> RenovarTemporal(string id, int version, CancellationToken ct);
    Task Vincular(string id, int version, CancellationToken ct);
    Task Coordinador(string id, int version, bool activo, CancellationToken ct);
    Task<CuentaEditadaDto> Editar(string id, EditarCuentaInput input, CancellationToken ct);
    Task Eliminar(string id, int version, CancellationToken ct);
    Task Estado(string id, int version, bool activo, CancellationToken ct);
}
