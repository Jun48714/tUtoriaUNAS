import { Link } from 'react-router-dom';
import { ArrowRight, Check, CircleAlert, Clock } from '../ui/icons';
import { Badge } from '../ui/StatusBadge';
import type { ElegibleConstancia, EstadoRequisitoConstancia } from '../../types/constancias';

const ETIQUETA_PASO: Record<
  EstadoRequisitoConstancia,
  { texto: string; tone: 'ok' | 'alerta' | 'riesgo' | 'neutro' }
> = {
  cumplido: { texto: 'Cumplido', tone: 'ok' },
  'en-curso': { texto: 'En proceso', tone: 'alerta' },
  observado: { texto: 'Observado', tone: 'riesgo' },
  pendiente: { texto: 'Pendiente', tone: 'neutro' },
};

const TEXTO_ACCION: Record<string, string> = {
  asignaciones: 'Ver estudiantes',
  sesiones: 'Ir a sesiones',
  'informe-enviado': 'Completar F02',
  'informe-aprobado': 'Revisar F02',
};

export interface ChecklistRequisitosProps {
  seguimiento: ElegibleConstancia;
  /** Cuando es `true`, redacta los avisos en segunda persona (vista del propio docente tutor). */
  esVistaPropia?: boolean;
  /** Muestra botones de acción (en modo solo lectura del coordinador tutor se ocultan). */
  mostrarAcciones?: boolean;
}

/**
 * Panel paso a paso que muestra exactamente qué requisitos cumplió un docente tutor y qué le falta
 * para que Administración apruebe y emita su Constancia de Cumplimiento de Tutoría.
 */
export function ChecklistRequisitosConstancia({
  seguimiento,
  esVistaPropia = false,
  mostrarAcciones = false,
}: ChecklistRequisitosProps) {
  const total = seguimiento.requisitos.length;
  const cumplidos = seguimiento.requisitos.filter((r) => r.cumplido).length;
  const porcentaje = total > 0 ? Math.round((cumplidos / total) * 100) : 0;

  return (
    <div className="const-checklist">
      <div className="const-checklist__resumen">
        <div className="const-checklist__cabecera">
          <div>
            <p className="const-checklist__etiqueta">Avance hacia la constancia</p>
            <p className="const-checklist__cifra">
              <strong>
                {cumplidos} de {total}
              </strong>{' '}
              requisitos cumplidos ({porcentaje}%)
            </p>
          </div>
          <Badge
            tone={
              seguimiento.estadoElegibilidad === 'emitida'
                ? 'info'
                : seguimiento.estadoElegibilidad === 'elegible'
                  ? 'ok'
                  : seguimiento.estadoElegibilidad === 'observado'
                    ? 'riesgo'
                    : 'alerta'
            }
          >
            {seguimiento.estadoElegibilidad === 'emitida'
              ? 'Constancia emitida'
              : seguimiento.estadoElegibilidad === 'elegible'
                ? 'Listo para emisión'
                : seguimiento.estadoElegibilidad === 'pendiente-validacion'
                  ? 'En revisión por Administración'
                  : seguimiento.estadoElegibilidad === 'observado'
                    ? 'Requiere subsanación'
                    : 'Con pendientes'}
          </Badge>
        </div>

        <div
          className="const-progreso"
          role="progressbar"
          aria-valuenow={porcentaje}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Porcentaje de requisitos cumplidos para la constancia"
        >
          <span className="const-progreso__barra" style={{ width: `${porcentaje}%` }} />
        </div>

        {seguimiento.faltantes.length > 0 && (
          <div className="const-faltantes-caja">
            <strong>
              {esVistaPropia
                ? 'Qué te falta para obtener tu constancia:'
                : 'Pendiente para emitir esta constancia:'}
            </strong>
            <ul>
              {seguimiento.faltantes.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <ol className="const-pasos" aria-label="Lista de requisitos de la constancia">
        {seguimiento.requisitos.map((req, indice) => {
          const meta = ETIQUETA_PASO[req.estado];
          return (
            <li key={req.clave} className={`const-paso const-paso--${req.estado}`}>
              <span className="const-paso__marca" aria-hidden="true">
                {req.estado === 'cumplido' ? (
                  <Check />
                ) : req.estado === 'observado' ? (
                  <CircleAlert />
                ) : req.estado === 'en-curso' ? (
                  <Clock />
                ) : (
                  <span>{indice + 1}</span>
                )}
              </span>

              <div className="const-paso__contenido">
                <div className="const-paso__fila">
                  <strong className="const-paso__titulo">{req.titulo}</strong>
                  <Badge tone={meta.tone}>{meta.texto}</Badge>
                </div>
                <p className="const-paso__detalle">{req.detalle}</p>
              </div>

              {mostrarAcciones && req.accionRuta && !req.cumplido && (
                <Link className="btn btn-falcon-default btn-sm const-paso__cta" to={req.accionRuta}>
                  {TEXTO_ACCION[req.clave] ?? 'Ir'}
                  <ArrowRight aria-hidden="true" />
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
