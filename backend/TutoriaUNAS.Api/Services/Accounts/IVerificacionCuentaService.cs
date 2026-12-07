using TutoriaUNAS.Api.DTOs;

namespace TutoriaUNAS.Api.Services.Accounts;

public interface IVerificacionCuentaService
{
    Task<CodigoEnCaminoDto> Solicitar(SolicitarCodigoInput input, CancellationToken ct);
    Task<EstadoCorreoDto> ValidarCorreo(ValidarCorreoInput input, CancellationToken ct);
    Task<CodigoValidadoDto> Confirmar(ConfirmarCodigoInput input, CancellationToken ct);
    Task<CuentaCompletadaDto> Completar(CompletarCuentaInput input, CancellationToken ct);
}
