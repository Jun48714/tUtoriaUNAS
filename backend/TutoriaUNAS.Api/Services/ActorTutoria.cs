using TutoriaUNAS.Api.Domain;
using TutoriaUNAS.Api.DTOs;
using TutoriaUNAS.Api.Entities;

namespace TutoriaUNAS.Api.Services;

public sealed record ActorTutoria(
    UsuarioEntity Usuario,
    PersonaEntity Persona,
    Dictionary<string, string[]> Permisos,
    string? EscuelaSeleccionada = null,
    bool ConsultaInstitucional = false)
{
    public bool Puede(string recurso, string accion) => Permisos.TryGetValue(recurso, out var acciones) && acciones.Contains(accion);

    public void Exigir(string recurso, string accion) =>
        TutoriaError.Exigir(Puede(recurso, accion), "Tu cuenta no tiene permiso para esta operación.", 403);

    public string Id => Usuario.PersonaId;
    public string Rol => Usuario.Rol;
    public bool AdminInstitucional => Rol == "coordinacion" && Usuario.AdminInstitucional;
    public bool CoordinadorEscuela => Rol == "tutor" && Usuario.CoordinadorEscuela;
    public string EscuelaId => EscuelaSeleccionada ?? Usuario.EscuelaId;

    public ActorTutoria ParaEscuela(string? escuela) => ConsultaInstitucional && !string.IsNullOrEmpty(escuela)
        ? this with { EscuelaSeleccionada = escuela, ConsultaInstitucional = false }
        : this;

    public void ExigirEscuelaParaGestion() => TutoriaError.Exigir(!ConsultaInstitucional, "Selecciona la escuela para esta gestión.");

    public UsuarioDto Dto => new(
        Usuario.Rol == "coordinacion" ? Usuario.Id : Id,
        Rol,
        JsonDatos.Texto(Persona.DatosJson, "nombres") + " " + JsonDatos.Texto(Persona.DatosJson, "apellidos"),
        Usuario.Identificador,
        JsonDatos.Texto(Persona.DatosJson, "correo"),
        Id,
        AdminInstitucional,
        CoordinadorEscuela);
}
