namespace TutoriaUNAS.Api.Domain;

/// <summary>
/// Plantilla institucional del Plan de Acción Tutorial: la misma estructura y los mismos textos base que usan
/// todas las escuelas (Res. 500-2022-CU-R-UNAS). <c>{unidad}</c> y <c>{anio}</c> se reemplazan al armar el plan.
/// Formato del texto: "## " es subtítulo numerado, "- " es viñeta y "  - " es viñeta de segundo nivel.
/// </summary>
public static class PlantillaPlanAccion
{
    public sealed record Seccion(string Clave, string Titulo, string TextoBase);
    public sealed record ActividadBase(int Semestre, string Actividad, string Responsable, int[] Meses);

    public const string Unidad = "unidad";
    public const string Facultad = "facultad";
    /// <summary>Relación de estudiantes con riesgo de retiro definitivo (art. 33 b): la Comisión la escribe cuando el área académica la remite.</summary>
    public const string Riesgo = "riesgo";
    public const string RiesgoBase = "Esta relación se incorporará cuando el área académica remita los semestres de suspensión y el promedio ponderado semestral (PPS) de los estudiantes.";
    public const string Actividades = "actividades";
    public const string ActividadesEspecificas = "actividadesEspecificas";
    public const string Horario = "horario";
    public const string Tutorados = "tutorados";

    /// <summary>Secciones en el orden del documento. Las de horario y tutorados solo tienen su párrafo introductorio fijo.</summary>
    public static readonly Seccion[] Secciones =
    [
        new("presentacion", "Presentación",
            "El presente Plan de Acción Tutorial (PAT) de la {unidad} se formula en concordancia con el Reglamento de Tutoría de la Universidad Nacional Agraria de la Selva, aprobado mediante Resolución N.º 500-2022-CU-R-UNAS, y tiene como finalidad fortalecer el acompañamiento académico, personal y formativo de los estudiantes, contribuyendo a su permanencia, rendimiento y formación integral.\n" +
            "La tutoría universitaria constituye un eje fundamental de la gestión pedagógica institucional, orientada a prevenir la deserción, fortalecer el desempeño académico y atender oportunamente las necesidades académicas y personales de los estudiantes. En la {unidad}, el PAT permitirá atender de manera sistemática las particularidades formativas de la carrera y las exigencias académicas propias de la especialidad."),
        new("marcoNormativo", "Marco normativo",
            "- Artículo 88 de la Ley N.° 30220 – Ley Universitaria.\n" +
            "- Artículo 170 del Estatuto de la Universidad Nacional Agraria de la Selva.\n" +
            "- Artículo 25 de la Resolución N.º 002-2026-CU-R-UNAS, Reglamento de Docentes de la Universidad Nacional Agraria de la Selva.\n" +
            "- Reglamento de Tutoría de la UNAS, aprobado por Resolución N.º 500-2022-CU-R-UNAS.\n" +
            "- Modelo de Licenciamiento y Acreditación vigente (SUNEDU – SINEACE)."),
        new("objetivo", "Objetivos",
            "## Objetivo general\n" +
            "Implementar un sistema de tutoría integral en la {unidad} que contribuya al desarrollo académico, personal y profesional de los estudiantes, conforme al Reglamento de Tutoría de la UNAS.\n" +
            "## Objetivos específicos\n" +
            "- Brindar orientación académica permanente a los estudiantes durante su trayectoria universitaria.\n" +
            "- Identificar oportunamente factores de riesgo académico y personal.\n" +
            "- Fortalecer habilidades de estudio y desempeño académico.\n" +
            "- Promover la adaptación universitaria, especialmente en estudiantes de los primeros ciclos.\n" +
            "- Orientar a los estudiantes en la construcción de su proyecto académico y profesional."),
        new("alcance", "Alcance",
            "El presente PAT es de aplicación obligatoria para los estudiantes, docentes tutores y autoridades académicas de la {unidad}."),
        new("responsable", "Responsable del plan",
            "El responsable de la elaboración del plan de acción tutorial es la Comisión de Tutoría en coordinación con los docentes tutores."),
        new("horasAtencion", "Horas de atención a la tutoría",
            "Según el artículo 25° del Reglamento del Docente de la UNAS, correspondiente a la distribución de la carga no lectiva.\n" +
            "En el caso de la {unidad}, los docentes desempeñarán la tutoría durante el año académico {anio}.\n" +
            "Mediante el presente PAT se establece el tiempo de dos (02) horas pedagógicas semanales para la atención de cada docente tutor, en el horario establecido, publicado y socializado con sus tutorados."),
        new("mecanismos", "Mecanismos para el acompañamiento y seguimiento al estudiante",
            "Para que el docente tutor pueda dar el acompañamiento y seguimiento a los estudiantes se debe priorizar:\n" +
            "- Capacitación a los docentes tutores en materia del acompañamiento que se debe brindar a los estudiantes.\n" +
            "- Sensibilizar al docente tutor sobre la importancia del rol que cumple en el acercamiento con los estudiantes.\n" +
            "Para ello, el Área de Tutoría y Capacitación de la Dirección de Gestión Pedagógica y el Área de Psicopedagogía de la Dirección de Bienestar Universitario articularán capacitaciones para los docentes.\n" +
            "Los mecanismos para el acompañamiento al estudiante son:\n" +
            "- Como primer medio de ejecución, el diagnóstico de las necesidades de los estudiantes; para ello, la Comisión Permanente de Tutoría se reunirá con los miembros de los centros federados, con la finalidad de articular actividades académicas con las áreas pertinentes.\n" +
            "- Como segundo medio de ejecución, el seguimiento de las calificaciones registradas por el docente en la intranet. Una calificación inferior al promedio mínimo de aprobación genera una alerta a los docentes tutores, que permite intervenir para mejorar el desempeño del estudiante y prevenir la pérdida de cursos.\n" +
            "- A nivel individual:\n" +
            "  - A nivel personal (elaboración de horario personal, elaboración del proyecto de vida, motivación).\n" +
            "  - A nivel académico (evaluación del rendimiento académico, motivación).\n" +
            "  - A nivel profesional (especialización profesional, motivación).\n" +
            "  - Actividades complementarias (derivaciones al servicio de psicopedagogía de ser necesario).\n" +
            "- A nivel grupal:\n" +
            "  - A nivel personal (presentación de la tutoría, motivación, dinámica grupal, integración).\n" +
            "  - A nivel académico (presentación del Reglamento de Estudios UNAS, hábitos de estudio, estilos de aprendizaje, técnicas de estudio, cierre del curso).\n" +
            "  - A nivel profesional (perfil profesional en el mercado laboral, preparación del currículum vitae, estrategias en las entrevistas personales).\n" +
            "  - Actividades complementarias (motivación para asistir a talleres realizados por el servicio de psicopedagogía)."),
        new("estrategias", "Estrategias para superar deficiencias detectadas en los estudiantes",
            "Las estrategias que define la {unidad} son:\n" +
            "- Derivar a las unidades correspondientes o especialistas, de acuerdo con las problemáticas detectadas, de cualquier índole, consideradas en el plan de acción tutorial, para su atención y solución.\n" +
            "- Fortalecer el perfil estudiantil."),
        new(Actividades, "Descripción de actividades",
            "Con base en el objetivo general y los objetivos específicos considerados en el presente plan, se propone la realización de las siguientes acciones tutoriales por semestre académico durante el {anio}."),
        new(ActividadesEspecificas, "Actividades específicas",
            "- Publicación y difusión de los horarios de tutoría de los docentes tutores en el periódico mural y medios institucionales, a fin de garantizar el acceso oportuno de los estudiantes al servicio de tutoría académica y de acompañamiento.\n" +
            "- Elaborar y actualizar el directorio oficial de docentes tutores y estudiantes tutorados de la escuela profesional."),
        new(Horario, "Horario de docentes tutores",
            "El horario de los docentes tutores de la {unidad} para el año académico {anio} se detalla a continuación:"),
        new(Tutorados, "Asignación de tutorados",
            "El registro de tutorados por año de ingreso de la {unidad} se detalla a continuación:"),
        new("difusion", "Difusión del plan",
            "A fin de informar a los estudiantes de la {unidad} sobre el desarrollo del plan de acción tutorial, el presente plan se difundirá a través de los siguientes medios:\n" +
            "- Publicación en la página web de la escuela profesional.\n" +
            "- Publicación en las instalaciones de la escuela profesional.\n" +
            "- Afiches sobre el plan en el periódico mural.\n" +
            "- Sesiones de socialización.\n" +
            "- Socialización de las actividades de tutoría y reforzamiento de cada docente tutor con sus tutorados.\n" +
            "- Uso de redes sociales:\n" +
            "  - WhatsApp de los docentes tutores por cada año de estudios.\n" +
            "  - Facebook."),
        new("evaluacion", "Evaluación",
            "La evaluación está orientada a valorar la calidad y los logros obtenidos con la aplicación del plan de acción tutorial."),
    ];

    /// <summary>Secciones cuyo texto puede ajustar la Comisión (las de horario y tutorados se generan).</summary>
    public static readonly HashSet<string> Editables =
        [.. Secciones.Select(s => s.Clave).Where(c => c is not (Horario or Tutorados)), Unidad, Facultad, Riesgo];

    /// <summary>Hitos institucionales comunes a todas las escuelas (cuadros 01 y 02 de los planes 2026).</summary>
    public static ActividadBase[] ActividadesInstitucionales(int anio) =>
    [
        new(1, "Conformar la Comisión de Tutoría", "Facultad", [3]),
        new(1, $"Designación de docentes tutores y tutorados {anio}", "Comisión Permanente de Tutoría", [3]),
        new(1, $"Elaborar el Plan de Acción Tutorial {anio}", "Comisión Permanente de Tutoría", [3]),
        new(1, $"Presentar el Plan de Acción Tutorial {anio} al decano para su aprobación en Consejo de Facultad", "Comisión Permanente de Tutoría", [3]),
        new(1, "Presentar el Plan de Acción Tutorial aprobado al Vicerrectorado Académico", "Decano de la Facultad", [3]),
        new(1, "Capacitación a docentes tutores", "Área de Tutoría y Capacitación Docente", [4]),
        new(1, "Tutorías grupales e individuales", "Docentes tutores", [4, 5, 6, 7]),
        new(1, "Elaborar el informe semestral de tutoría (F02) y presentarlo a la Comisión Permanente de Tutoría", "Docente tutor", [7]),
        new(1, $"Consolidar y elaborar el informe general del semestre {anio}-I sobre el proceso de acción tutorial (F01)", "Comisión Permanente de Tutoría", [7]),
        new(1, "Remitir el informe semestral al decano con copia al Vicerrectorado Académico", "Comisión Permanente de Tutoría", [7]),
        new(2, "Capacitación a docentes tutores", "Área de Tutoría y Capacitación Docente", [9]),
        new(2, "Tutorías grupales e individuales", "Docentes tutores", [8, 9, 10, 11, 12]),
        new(2, "Elaborar el informe semestral de tutoría (F02) y presentarlo a la Comisión Permanente de Tutoría", "Docente tutor", [12]),
        new(2, $"Consolidar y elaborar el informe general del semestre {anio}-II sobre el proceso de acción tutorial (F01)", "Comisión Permanente de Tutoría", [12]),
        new(2, "Remitir el informe semestral al decano con copia al Vicerrectorado Académico", "Comisión Permanente de Tutoría", [12]),
        new(2, $"Elaborar el Plan de Acción Tutorial {anio + 1}", "Comisión Permanente de Tutoría", [11]),
        new(2, $"Presentar el Plan de Acción Tutorial {anio + 1} al decano para su aprobación en Consejo de Facultad", "Comisión Permanente de Tutoría", [11]),
        new(2, $"Presentar el Plan de Acción Tutorial {anio + 1} aprobado al Vicerrectorado Académico", "Decano de la Facultad", [12]),
    ];

    public static string Aplicar(string texto, string unidad, int anio) =>
        texto.Replace("{unidad}", unidad, StringComparison.Ordinal).Replace("{anio}", anio.ToString(System.Globalization.CultureInfo.InvariantCulture), StringComparison.Ordinal);

    /// <summary>Semestre I: marzo a julio; semestre II: agosto a diciembre (enero y febrero quedan en el II del año anterior).</summary>
    public static int SemestreDeMes(int mes) => mes is >= 3 and <= 7 ? 1 : 2;

    public static readonly string[] Dias = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
}
