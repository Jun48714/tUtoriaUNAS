using System.Globalization;
using System.IO.Compression;
using System.Security;
using System.Text;
using System.Xml.Linq;
using TutoriaUNAS.Api.Domain;
using TutoriaUNAS.Api.DTOs;

namespace TutoriaUNAS.Api.Services;

/// <summary>
/// Genera el .docx del Plan de Acción Tutorial con la portada institucional y el cuerpo en formato APA 7:
/// Times New Roman 12, interlineado doble, sangría de 1,27 cm, márgenes de 2,54 cm, títulos de nivel 1 centrados
/// y de nivel 2 a la izquierda en negrita, tablas con solo líneas horizontales, título en cursiva y nota, y número
/// de página arriba a la derecha (sin número en la portada). El formato vive en los estilos de Word, así el
/// documento sigue ordenado si la Comisión lo edita. La plantilla no contiene datos personales.
/// </summary>
public static class PlanAccionWord
{
    private const string Recurso = "plan-accion-tutorial.docx";
    private static readonly XNamespace W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    private static readonly CultureInfo Peru = CultureInfo.GetCultureInfo("es-PE");
    private const int NumeracionVinetas = 39;
    private const int Margen = 1440;
    private const int AnchoTexto = 11907 - 2 * Margen;
    private static readonly (int Mes, string Nombre)[] MesesI = [(3, "Mar"), (4, "Abr"), (5, "May"), (6, "Jun"), (7, "Jul")];
    private static readonly (int Mes, string Nombre)[] MesesII = [(8, "Ago"), (9, "Set"), (10, "Oct"), (11, "Nov"), (12, "Dic")];

    private sealed record Celda(string Texto, bool Centrada = false, string? Segunda = null);

    public static byte[] Generar(PlanAccionDto plan)
    {
        using var salida = new MemoryStream();
        using (var plantilla = AbrirPlantilla()) plantilla.CopyTo(salida);
        using (var zip = new ZipArchive(salida, ZipArchiveMode.Update, leaveOpen: true))
        {
            Transformar(zip, "word/styles.xml", EstilosApa);
            Transformar(zip, "word/header1.xml", d => Reemplazar(d, NumeroDePagina()));
            Transformar(zip, "word/footer1.xml", d => Reemplazar(d, "<w:p/>"));
            Transformar(zip, "word/document.xml", d => Documento(d, plan));
        }
        return salida.ToArray();
    }

    private static Stream AbrirPlantilla()
    {
        var ensamblado = typeof(PlanAccionWord).Assembly;
        var nombre = ensamblado.GetManifestResourceNames().Single(n => n.EndsWith(Recurso, StringComparison.Ordinal));
        return ensamblado.GetManifestResourceStream(nombre)!;
    }

    private static void Transformar(ZipArchive zip, string ruta, Action<XDocument> cambio)
    {
        var entrada = zip.GetEntry(ruta) ?? throw new InvalidOperationException($"La plantilla del PAT no tiene {ruta}.");
        XDocument xml;
        using (var lector = entrada.Open()) xml = XDocument.Load(lector);
        cambio(xml);
        entrada.Delete();
        using var escritor = zip.CreateEntry(ruta, CompressionLevel.Optimal).Open();
        xml.Save(escritor, SaveOptions.DisableFormatting);
    }

    private static IEnumerable<XElement> Fragmento(string xml) =>
        XElement.Parse($"<raiz xmlns:w=\"{W}\">{xml}</raiz>").Elements();

    private static void Reemplazar(XDocument xml, string contenido)
    {
        xml.Root!.RemoveNodes();
        xml.Root.Add(Fragmento(contenido));
    }

    private static void Documento(XDocument xml, PlanAccionDto plan)
    {
        var cuerpo = xml.Root!.Element(W + "body") ?? throw new InvalidOperationException("La plantilla del PAT no tiene cuerpo.");
        var marcador = cuerpo.Elements(W + "p").SingleOrDefault(p => p.Value == "{{CONTENIDO}}")
            ?? throw new InvalidOperationException("La plantilla del PAT no tiene el marcador de contenido.");
        // La portada solo conserva sus dibujos (fondo y título): los párrafos vacíos que la rellenaban dependían del
        // interlineado y, con el doble espacio de APA, desbordaban a una segunda página.
        foreach (var vacio in marcador.ElementsBeforeSelf(W + "p").Where(p => !p.Descendants(W + "drawing").Any()).ToArray()) vacio.Remove();
        foreach (var texto in cuerpo.Descendants(W + "t"))
            texto.Value = texto.Value
                .Replace("{{ANIO}}", plan.Anio.ToString(CultureInfo.InvariantCulture), StringComparison.Ordinal)
                .Replace("{{UNIDAD}}", plan.Unidad.ToUpper(Peru), StringComparison.Ordinal);
        marcador.ReplaceWith(Fragmento(Contenido(plan)));

        var seccion = cuerpo.Element(W + "sectPr")!;
        var margen = seccion.Element(W + "pgMar")!;
        foreach (var lado in new[] { "top", "right", "bottom", "left" }) margen.SetAttributeValue(W + lado, Margen);
        margen.SetAttributeValue(W + "header", 720);
        margen.SetAttributeValue(W + "footer", 720);
        // Primera página distinta: la portada no lleva número de página.
        if (seccion.Element(W + "titlePg") is null)
        {
            var primera = new XElement(W + "titlePg");
            if (seccion.Element(W + "docGrid") is { } rejilla) rejilla.AddBeforeSelf(primera);
            else seccion.Add(primera);
        }
    }

    private static string Contenido(PlanAccionDto plan)
    {
        var x = new StringBuilder();
        var tabla = 0;
        x.Append(SaltoPagina());
        x.Append(Parrafo("Contenido", "TtuloTDC"));
        x.Append("<w:p><w:r><w:fldChar w:fldCharType=\"begin\" w:dirty=\"true\"/></w:r><w:r><w:instrText xml:space=\"preserve\"> TOC \\o \"1-2\" \\h \\z \\u </w:instrText></w:r>" +
                 "<w:r><w:fldChar w:fldCharType=\"separate\"/></w:r><w:r><w:t>Abra el documento en Word y acepte actualizar los campos para ver el índice.</w:t></w:r>" +
                 "<w:r><w:fldChar w:fldCharType=\"end\"/></w:r></w:p>");
        x.Append(SaltoPagina());

        foreach (var seccion in plan.Secciones)
        {
            switch (seccion.Clave)
            {
                case PlantillaPlanAccion.ActividadesEspecificas:
                    continue;
                case PlantillaPlanAccion.Actividades:
                    x.Append(Parrafo(seccion.Titulo, "Ttulo1"));
                    Bloque(x, seccion.Texto);
                    x.Append(Parrafo("Actividades generales", "Ttulo2"));
                    foreach (var (semestre, meses) in new[] { ("I", MesesI), ("II", MesesII) })
                    {
                        x.Append(Titulo(++tabla, $"Actividades programadas para el semestre {plan.Anio}-{semestre}"));
                        var filas = plan.Actividades.Where(a => a.Semestre == semestre).Select(a =>
                            new[] { new Celda(a.Actividad, Segunda: a.Detalle.Length > 0 ? a.Detalle : null), new Celda(a.Responsable) }
                                .Concat(meses.Select(m => new Celda(a.Meses.Contains(m.Mes) ? "X" : "", true))).ToArray());
                        x.Append(Tabla([3726, 2300, 600, 600, 600, 600, 600], ["Actividad", "Responsable", .. meses.Select(m => m.Nombre)], filas, [false, false, true, true, true, true, true]));
                        x.Append(Nota("X indica el mes en que se ejecuta la actividad. Los hitos institucionales provienen del Reglamento de Tutoría; las demás actividades, del plan de la escuela registrado en el sistema."));
                    }
                    var especificas = plan.Secciones.FirstOrDefault(s => s.Clave == PlantillaPlanAccion.ActividadesEspecificas);
                    if (especificas is not null)
                    {
                        x.Append(Parrafo(especificas.Titulo, "Ttulo2"));
                        Bloque(x, especificas.Texto);
                    }
                    break;
                case PlantillaPlanAccion.Horario:
                    x.Append(Parrafo(seccion.Titulo, "Ttulo1"));
                    Bloque(x, seccion.Texto);
                    x.Append(Titulo(++tabla, $"Horario de atención de los docentes tutores de la {plan.Unidad}"));
                    x.Append(Tabla([500, 950, 1876, 1800, 620, 880, 1250, 1150],
                        ["N.°", "DNI", "Docente tutor", "Correo institucional", "Horas", "Día", "Hora", "Lugar"],
                        plan.Tutores.Select((t, i) => new[]
                        {
                            new Celda((i + 1).ToString(CultureInfo.InvariantCulture), true), new Celda(t.Dni ?? "—", true), new Celda(t.Nombre), new Celda(t.Correo),
                            new Celda(t.HorasSemanales?.ToString(CultureInfo.InvariantCulture) ?? "—", true), new Celda(t.Dia ?? "—", true),
                            new Celda(t.Horario ?? "—", true), new Celda(t.Lugar ?? "—"),
                        }), [true, true, false, false, true, true, true, false], tamano: 18));
                    x.Append(Nota("Horas = horas pedagógicas semanales de atención. Datos registrados por cada docente tutor en el Sistema de Gestión de Tutoría."));
                    break;
                case PlantillaPlanAccion.Tutorados:
                    x.Append(Parrafo(seccion.Titulo, "Ttulo1"));
                    Bloque(x, seccion.Texto);
                    foreach (var grupo in plan.Tutorados)
                    {
                        x.Append(Titulo(++tabla, grupo.Titulo));
                        x.Append(Tabla([500, 1300, 4150, 600, 2476], ["N.°", "Código", "Estudiante", "TCA", "Docente tutor"],
                            grupo.Estudiantes.Select((e, i) => new[]
                            {
                                new Celda((i + 1).ToString(CultureInfo.InvariantCulture), true), new Celda(e.Codigo, true), new Celda(e.Nombre),
                                new Celda(e.Tca?.ToString(CultureInfo.InvariantCulture) ?? "—", true), new Celda(e.Tutor ?? "Por asignar"),
                            }), [true, true, false, true, false]));
                        x.Append(Nota("TCA = total de créditos aprobados. Fuente: padrón académico y asignaciones de tutoría vigentes."));
                    }
                    x.Append(Parrafo($"Primer año (ingresantes {plan.Anio})", "Ttulo2"));
                    x.Append(Parrafo(plan.Ingresantes, "TextoAPA"));
                    x.Append(Parrafo("Estudiantes con riesgo de retiro definitivo (artículo 33 b del Reglamento de Estudios)", "Ttulo2"));
                    x.Append(Parrafo("Esta relación se incorporará cuando el área académica remita los semestres de suspensión y el promedio ponderado semestral (PPS) de los estudiantes.", "TextoAPA"));
                    break;
                default:
                    x.Append(Parrafo(seccion.Titulo, "Ttulo1"));
                    Bloque(x, seccion.Texto);
                    break;
            }
        }
        return x.ToString();
    }

    /// <summary>"## " título de nivel 2, "- " viñeta, "  - " viñeta de segundo nivel; lo demás es párrafo con sangría.</summary>
    private static void Bloque(StringBuilder x, string texto)
    {
        foreach (var linea in texto.Replace("\r\n", "\n", StringComparison.Ordinal).Split('\n'))
        {
            if (string.IsNullOrWhiteSpace(linea)) continue;
            if (linea.StartsWith("## ", StringComparison.Ordinal)) x.Append(Parrafo(linea[3..].Trim(), "Ttulo2"));
            else if (linea.StartsWith("  - ", StringComparison.Ordinal)) x.Append(Vineta(linea[4..].Trim(), 1));
            else if (linea.StartsWith("- ", StringComparison.Ordinal)) x.Append(Vineta(linea[2..].Trim(), 0));
            else x.Append(Parrafo(linea.Trim(), "TextoAPA"));
        }
    }

    private static string Texto(string valor) => SecurityElement.Escape(valor) ?? "";
    private static string Run(string texto, string rpr = "") => $"<w:r>{rpr}<w:t xml:space=\"preserve\">{Texto(texto)}</w:t></w:r>";
    private static string Parrafo(string texto, string estilo) => $"<w:p><w:pPr><w:pStyle w:val=\"{estilo}\"/></w:pPr>{Run(texto)}</w:p>";
    private static string SaltoPagina() => "<w:p><w:r><w:br w:type=\"page\"/></w:r></w:p>";

    private static string Vineta(string texto, int nivel) =>
        $"<w:p><w:pPr><w:pStyle w:val=\"Prrafodelista\"/><w:numPr><w:ilvl w:val=\"{nivel}\"/><w:numId w:val=\"{NumeracionVinetas}\"/></w:numPr>" +
        $"<w:ind w:left=\"{1080 + nivel * 360}\" w:hanging=\"360\"/></w:pPr>{Run(texto)}</w:p>";

    /// <summary>APA 7: «Tabla N» en negrita y, debajo, el título en cursiva.</summary>
    private static string Titulo(int numero, string titulo) =>
        Parrafo($"Tabla {numero}", "EtiquetaTabla") + Parrafo(titulo, "TituloTabla");

    private static string Nota(string texto) =>
        $"<w:p><w:pPr><w:pStyle w:val=\"NotaTabla\"/></w:pPr>{Run("Nota.", "<w:rPr><w:i/><w:iCs/></w:rPr>")}{Run(" " + texto)}</w:p>";

    private static string Tabla(int[] anchos, string[] cabecera, IEnumerable<Celda[]> filas, bool[] centradas, int tamano = 20)
    {
        const string linea = "w:val=\"single\" w:sz=\"8\" w:space=\"0\" w:color=\"000000\"";
        const string sinLinea = "w:val=\"nil\"";
        var x = new StringBuilder();
        x.Append($"<w:tbl><w:tblPr><w:tblW w:w=\"{AnchoTexto}\" w:type=\"dxa\"/><w:tblBorders><w:top {linea}/><w:left {sinLinea}/><w:bottom {linea}/>" +
                 $"<w:right {sinLinea}/><w:insideH {sinLinea}/><w:insideV {sinLinea}/></w:tblBorders><w:tblLayout w:type=\"fixed\"/>" +
                 "<w:tblCellMar><w:left w:w=\"80\" w:type=\"dxa\"/><w:right w:w=\"80\" w:type=\"dxa\"/></w:tblCellMar><w:tblLook w:val=\"0020\"/></w:tblPr><w:tblGrid>");
        foreach (var ancho in anchos) x.Append($"<w:gridCol w:w=\"{ancho}\"/>");
        x.Append("</w:tblGrid><w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>");
        for (var i = 0; i < cabecera.Length; i++)
            x.Append($"<w:tc><w:tcPr><w:tcW w:w=\"{anchos[i]}\" w:type=\"dxa\"/><w:tcBorders><w:bottom {linea}/></w:tcBorders><w:vAlign w:val=\"bottom\"/></w:tcPr>" +
                     CeldaXml(new Celda(cabecera[i], centradas[i]), tamano, negrita: true) + "</w:tc>");
        x.Append("</w:tr>");
        var hayFilas = false;
        foreach (var fila in filas)
        {
            hayFilas = true;
            x.Append("<w:tr><w:trPr><w:cantSplit/></w:trPr>");
            for (var i = 0; i < fila.Length; i++)
                x.Append($"<w:tc><w:tcPr><w:tcW w:w=\"{anchos[i]}\" w:type=\"dxa\"/></w:tcPr>{CeldaXml(fila[i], tamano)}</w:tc>");
            x.Append("</w:tr>");
        }
        if (!hayFilas)
            x.Append($"<w:tr><w:tc><w:tcPr><w:tcW w:w=\"{anchos.Sum()}\" w:type=\"dxa\"/><w:gridSpan w:val=\"{anchos.Length}\"/></w:tcPr>" +
                     $"{CeldaXml(new Celda("Sin registros por ahora.", true), tamano)}</w:tc></w:tr>");
        x.Append("</w:tbl>");
        return x.ToString();
    }

    private static string CeldaXml(Celda c, int tamano, bool negrita = false)
    {
        var rpr = $"<w:rPr>{(negrita ? "<w:b/><w:bCs/>" : "")}<w:sz w:val=\"{tamano}\"/><w:szCs w:val=\"{tamano}\"/></w:rPr>";
        var alineacion = c.Centrada ? "<w:jc w:val=\"center\"/>" : "";
        var xml = $"<w:p><w:pPr><w:pStyle w:val=\"TextoTabla\"/>{alineacion}</w:pPr>{Run(c.Texto, rpr)}</w:p>";
        if (c.Segunda is { Length: > 0 })
            xml += $"<w:p><w:pPr><w:pStyle w:val=\"TextoTabla\"/></w:pPr>{Run(c.Segunda, $"<w:rPr><w:i/><w:iCs/><w:sz w:val=\"{tamano - 2}\"/><w:szCs w:val=\"{tamano - 2}\"/></w:rPr>")}</w:p>";
        return xml;
    }

    private static string NumeroDePagina() =>
        "<w:p><w:pPr><w:pStyle w:val=\"Normal\"/><w:jc w:val=\"right\"/></w:pPr><w:r><w:fldChar w:fldCharType=\"begin\"/></w:r>" +
        "<w:r><w:instrText xml:space=\"preserve\"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType=\"separate\"/></w:r>" +
        "<w:r><w:t>2</w:t></w:r><w:r><w:fldChar w:fldCharType=\"end\"/></w:r></w:p>";

    /// <summary>Estilos del cuerpo según APA 7. Reemplazan los homónimos de la plantilla y agregan los de tablas.</summary>
    private static void EstilosApa(XDocument xml)
    {
        const string fuente = "<w:rFonts w:ascii=\"Times New Roman\" w:eastAsia=\"Times New Roman\" w:hAnsi=\"Times New Roman\" w:cs=\"Times New Roman\"/>";
        const string doble = "<w:spacing w:before=\"0\" w:after=\"0\" w:line=\"480\" w:lineRule=\"auto\"/>";
        const string negro = "<w:color w:val=\"000000\"/>";
        string Parrafo(string id, string nombre, string pPr, string rPr = "", string basado = "Normal", string siguiente = "TextoAPA") =>
            $"<w:style w:type=\"paragraph\" w:customStyle=\"{(id is "Normal" or "Ttulo1" or "Ttulo2" or "Prrafodelista" or "TtuloTDC" or "TDC1" or "TDC2" ? "0" : "1")}\" w:styleId=\"{id}\">" +
            $"<w:name w:val=\"{nombre}\"/>{(id == "Normal" ? "" : $"<w:basedOn w:val=\"{basado}\"/>")}<w:next w:val=\"{siguiente}\"/><w:qFormat/>" +
            $"<w:pPr>{pPr}</w:pPr><w:rPr>{rPr}</w:rPr></w:style>";
        var estilos = new[]
        {
            Parrafo("Normal", "Normal", "<w:spacing w:before=\"0\" w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/>",
                fuente + negro + "<w:sz w:val=\"24\"/><w:szCs w:val=\"24\"/><w:lang w:val=\"es-PE\" w:eastAsia=\"es-PE\"/>", siguiente: "Normal"),
            Parrafo("TextoAPA", "Texto APA", doble + "<w:ind w:firstLine=\"720\"/>"),
            Parrafo("Ttulo1", "heading 1", "<w:keepNext/><w:keepLines/>" + doble + "<w:jc w:val=\"center\"/><w:outlineLvl w:val=\"0\"/>", "<w:b/><w:bCs/>"),
            Parrafo("Ttulo2", "heading 2", "<w:keepNext/><w:keepLines/>" + doble + "<w:outlineLvl w:val=\"1\"/>", "<w:b/><w:bCs/>"),
            Parrafo("Prrafodelista", "List Paragraph", doble + "<w:ind w:left=\"1080\" w:hanging=\"360\"/>"),
            Parrafo("TtuloTDC", "TOC Heading", doble + "<w:jc w:val=\"center\"/><w:outlineLvl w:val=\"9\"/>", "<w:b/><w:bCs/>", siguiente: "Normal"),
            Parrafo("TDC1", "toc 1", $"<w:tabs><w:tab w:val=\"right\" w:leader=\"dot\" w:pos=\"{AnchoTexto}\"/></w:tabs><w:spacing w:before=\"0\" w:after=\"0\" w:line=\"360\" w:lineRule=\"auto\"/>",
                siguiente: "Normal"),
            Parrafo("TDC2", "toc 2", $"<w:tabs><w:tab w:val=\"right\" w:leader=\"dot\" w:pos=\"{AnchoTexto}\"/></w:tabs><w:spacing w:before=\"0\" w:after=\"0\" w:line=\"360\" w:lineRule=\"auto\"/><w:ind w:left=\"480\"/>",
                siguiente: "Normal"),
            Parrafo("EtiquetaTabla", "Etiqueta de tabla APA", "<w:keepNext/><w:spacing w:before=\"240\" w:after=\"0\" w:line=\"480\" w:lineRule=\"auto\"/>", "<w:b/><w:bCs/>", siguiente: "TituloTabla"),
            Parrafo("TituloTabla", "Título de tabla APA", "<w:keepNext/>" + doble, "<w:i/><w:iCs/>", siguiente: "Normal"),
            Parrafo("TextoTabla", "Texto de tabla APA", "<w:spacing w:before=\"40\" w:after=\"40\" w:line=\"240\" w:lineRule=\"auto\"/>", siguiente: "TextoTabla"),
            Parrafo("NotaTabla", "Nota de tabla APA", "<w:spacing w:before=\"120\" w:after=\"240\" w:line=\"480\" w:lineRule=\"auto\"/>",
                "<w:sz w:val=\"20\"/><w:szCs w:val=\"20\"/>"),
        };
        var raiz = xml.Root!;
        foreach (var estilo in estilos.SelectMany(Fragmento))
        {
            var id = estilo.Attribute(W + "styleId")!.Value;
            var existente = raiz.Elements(W + "style").FirstOrDefault(s => (string?)s.Attribute(W + "styleId") == id);
            if (existente is null) raiz.Add(estilo);
            else
            {
                foreach (var atributo in existente.Attributes().Where(a => a.Name == W + "default")) estilo.SetAttributeValue(atributo.Name, atributo.Value);
                existente.ReplaceWith(estilo);
            }
        }
    }
}
