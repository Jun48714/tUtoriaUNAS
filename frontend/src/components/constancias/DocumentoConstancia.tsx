import { useMemo } from 'react';
import unasLogo from '../../assets/unas-logo-mark-120.png';
import logoTutoriaGeneral from '../../assets/logo-tutoria-capacitacion.svg';
import type { ConstanciaInstantanea, EstadoConstancia } from '../../types/constancias';
import { encodeQr, qrSvgPath } from '../../utils/qrCode';

const MESES_LARGO = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'setiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

function fechaInstitucional(iso: string): string {
  const partes = iso.slice(0, 10).split('-').map(Number);
  const [anio, mes, dia] = partes;
  if (!anio || !mes || !dia || mes < 1 || mes > 12) return iso;
  return `${dia} de ${MESES_LARGO[mes - 1]} de ${anio}`;
}

function escuelaConPrefijo(nombre: string): string {
  const limpio = nombre.trim();
  if (/^escuela\s+profesional\s+de\s+/i.test(limpio)) return limpio;
  return `Escuela Profesional de ${limpio}`;
}

function facultadConPrefijo(nombre: string): string {
  const limpio = nombre.trim();
  if (/^facultad\s+de\s+/i.test(limpio)) return limpio;
  return `Facultad de ${limpio}`;
}

function oficioFormateado(numeroOficio: string): string {
  const limpio = numeroOficio.trim();
  if (/^oficio\b/i.test(limpio)) return limpio.toUpperCase();
  return `OFICIO N.° ${limpio.toUpperCase()}`;
}

export interface DocumentoConstanciaProps {
  numeroConstancia: string;
  codigoVerificacion: string;
  fechaEmision: string;
  estado?: EstadoConstancia;
  documento: ConstanciaInstantanea;
  /** URL base para el código QR de verificación (por defecto el origen actual). */
  baseUrlVerificacion?: string;
  /** Muestra una marca discreta si se visualiza un modelo de muestra sin emitir. */
  esModelo?: boolean;
}

/**
 * Documento oficial de 2 páginas (anverso + hoja de verificación QR) fiel al formato institucional
 * de la UNAS. Sirve tanto para la vista previa interactiva como para la exportación directa a PDF.
 */
export function DocumentoConstancia({
  numeroConstancia,
  codigoVerificacion,
  fechaEmision,
  estado = 'vigente',
  documento,
  baseUrlVerificacion,
  esModelo = false,
}: DocumentoConstanciaProps) {
  const origen =
    baseUrlVerificacion ??
    (typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://tutoria.unas.edu.pe');
  const urlVerificacion = `${origen.replace(/\/$/, '')}/verificar-constancia/${encodeURIComponent(codigoVerificacion)}`;

  const qr = useMemo(() => {
    const matrix = encodeQr(urlVerificacion);
    return { size: matrix.size, path: qrSvgPath(matrix) };
  }, [urlVerificacion]);

  const logoDerecho = documento.logoDerechoUrl?.trim() || logoTutoriaGeneral;
  const altLogoDerecho = documento.logoDerechoUrl?.trim()
    ? `Logo institucional de ${documento.escuelaNombre}`
    : 'Logo general de Tutoría y Capacitación Docente — UNAS';

  const facultadTexto = facultadConPrefijo(documento.facultadNombre);
  const escuelaTexto = escuelaConPrefijo(documento.escuelaNombre);
  const docenteCompleto =
    `${documento.tratamientoDocente} ${documento.docenteNombre.toUpperCase()}`.trim();
  const oficioTexto = oficioFormateado(documento.numeroOficio);

  return (
    <div
      className="const-doc"
      aria-label={`Constancia N.° ${numeroConstancia}`}
      data-estado={estado}
    >
      {/* PÁGINA 1: ANVERSO OFICIAL */}
      <article className="const-hoja const-hoja--anverso">
        {estado === 'anulada' && (
          <div
            className="const-marca-agua const-marca-agua--anulada"
            aria-label="Constancia anulada"
          >
            ANULADA
          </div>
        )}
        {esModelo && estado !== 'anulada' && (
          <div
            className="const-marca-agua const-marca-agua--modelo"
            aria-label="Vista previa del modelo"
          >
            MODELO DE VISTA PREVIA
          </div>
        )}

        <header className="const-membrete">
          <img
            src={unasLogo}
            alt="Escudo de la Universidad Nacional Agraria de la Selva"
            className="const-logo const-logo--izq"
          />
          <div className="const-membrete__centro">
            <p className="const-membrete__institucion">{documento.institucion}</p>
            <p className="const-membrete__facultad">{facultadTexto.toUpperCase()}</p>
          </div>
          <img src={logoDerecho} alt={altLogoDerecho} className="const-logo const-logo--der" />
        </header>

        <div className="const-linea-doble" aria-hidden="true" />

        <div className="const-lemas">
          <p>“{documento.decenio}”</p>
          <p>“{documento.nombreAnio}”</p>
        </div>

        <h1 className="const-titulo-numero">CONSTANCIA N.° {numeroConstancia}</h1>

        <p className="const-suscribe">EL QUE SUSCRIBE, {documento.cargoSuscribe},</p>

        <h2 className="const-hace-constar">HACE CONSTAR:</h2>

        <div className="const-cuerpo">
          <p>
            Que, <strong>{docenteCompleto}</strong>, docente adscrito a la {facultadTexto}, cumplió
            satisfactoriamente con la actividad no lectiva de tutoría correspondiente al{' '}
            <strong>semestre académico {documento.semestreId}</strong>, en calidad de{' '}
            <strong>docente tutor</strong> de la <strong>{escuelaTexto}</strong>, de conformidad con
            lo establecido en el Reglamento del Sistema de Tutoría de Pregrado, aprobado mediante{' '}
            <strong>{documento.resolucion}</strong>.
          </p>

          <p>
            El cumplimiento de dichas actividades se encuentra sustentado en el{' '}
            <strong>{oficioTexto}</strong>, mediante el cual se acredita la ejecución de{' '}
            <strong>{documento.actividadesAcreditadas}</strong>.
          </p>

          <p>
            Se expide la presente constancia a solicitud del interesado para los fines que estime
            conveniente.
          </p>
        </div>

        <p className="const-fecha">
          {documento.ciudadEmision}, {fechaInstitucional(fechaEmision)}
        </p>

        <footer className="const-firmas" data-total={documento.firmantes.length}>
          {documento.firmantes.map((firmante) => (
            <div key={`${firmante.orden}-${firmante.cargo}`} className="const-firma">
              {firmante.tipoFirma === 'digital' ? (
                <div className="const-firma__digital">
                  <img
                    src={unasLogo}
                    alt=""
                    aria-hidden="true"
                    className="const-firma__mini-logo"
                  />
                  <div className="const-firma__digital-meta">
                    <strong>UNAS</strong>
                    <span>Espacio reservado para firma digital</span>
                    <span>Fecha: {fechaEmision}</span>
                  </div>
                </div>
              ) : (
                <div className="const-firma__espacio" aria-hidden="true" />
              )}
              <div className="const-firma__linea" />
              {firmante.nombre.trim() ? (
                <p className="const-firma__nombre">{firmante.nombre.toUpperCase()}</p>
              ) : esModelo ? (
                <p className="const-firma__nombre const-firma__nombre--pendiente">
                  [Autoridad configurable]
                </p>
              ) : null}
              <p className="const-firma__cargo">{firmante.cargo}</p>
              {firmante.subtitulo && <p className="const-firma__subtitulo">{firmante.subtitulo}</p>}
            </div>
          ))}
        </footer>
      </article>

      {/* PÁGINA 2: REVERSO DE VERIFICACIÓN CON CÓDIGO QR */}
      <article
        className="const-hoja const-hoja--reverso"
        aria-label="Verificación de autenticidad por QR"
      >
        <div className="const-qr-marco">
          <div className="const-qr-caja">
            <svg
              className="const-qr-svg"
              viewBox={`-3 -3 ${qr.size + 6} ${qr.size + 6}`}
              role="img"
              aria-label={`Código QR de verificación para la Constancia N.° ${numeroConstancia}`}
              shapeRendering="crispEdges"
            >
              <rect x="-3" y="-3" width={qr.size + 6} height={qr.size + 6} fill="#ffffff" />
              <path d={qr.path} fill="#111111" />
            </svg>
          </div>
          <p className="const-qr-leyenda">
            Verifica la validez y autenticidad de la constancia escaneando el QR.
          </p>
          <p className="const-qr-numero">CONSTANCIA N.° {numeroConstancia}</p>
          <p className="const-qr-codigo">
            Código de verificación: <strong>{codigoVerificacion}</strong>
          </p>
          <p className="const-qr-url">{urlVerificacion}</p>
        </div>
      </article>
    </div>
  );
}
