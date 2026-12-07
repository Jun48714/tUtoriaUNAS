namespace TutoriaUNAS.Api.Services.Padron;

public interface IImportadorPadronService
{
    Task<object> Analizar(byte[] contenido, string archivo, string usuarioId, CancellationToken ct);
    Task<ResultadoImportacion> Confirmar(string token, ActorTutoria actor, CancellationToken ct);
}
