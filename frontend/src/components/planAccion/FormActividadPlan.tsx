import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { EliminarPersistente } from '../panels/OperacionPersistente';
import { Alert } from '../ui/Alert';
import { SearchableSelect } from '../ui/SearchableSelect';
import { Sheet } from '../ui/Sheet';
import { mutarSistema } from '../../services/apiSistema';
import { notifySaved } from '../../utils/operationFeedback';
import type { AlcanceActividad } from '../../types/domain';
import type { ActividadPersistida } from '../../types/sistema';
import { MESES, fechasDeMeses, mesesDeFechas, semestreDeMes, sonSeguidos } from './meses';
import type { Semestre } from './meses';

export interface OpcionResponsable {
  value: string;
  label: string;
  description?: string;
}

/**
 * Programa una actividad del plan en un panel lateral: nombre, responsable, semestre y meses (las X de los cuadros
 * 01 y 02). Problemática, objetivo y meta son opcionales: solo alimentan el informe del semestre (F01).
 */
export function FormActividadPlan({
  anio,
  alcance,
  actividad,
  meses: mesesIniciales,
  semestre: semestreInicial = 'I',
  responsables,
  responsableFijo,
  guardarMeses,
  onCerrar,
  onGuardado,
}: {
  anio: number;
  alcance: AlcanceActividad;
  actividad?: ActividadPersistida;
  /** Meses con que figura hoy en el plan (pueden diferir de sus fechas si la Comisión los movió). */
  meses?: number[];
  semestre?: Semestre;
  responsables?: OpcionResponsable[];
  responsableFijo?: string;
  /** Solo las de la escuela: guarda en el plan los meses que no caben en un rango seguido. */
  guardarMeses?(clave: string, meses: number[]): Promise<void>;
  onCerrar(): void;
  onGuardado(): void;
}) {
  const id = useId();
  const mesesActuales =
    mesesIniciales ?? (actividad ? mesesDeFechas(actividad.fechaInicio, actividad.fechaFin) : []);
  const [datos, setDatos] = useState({
    actividad: actividad?.actividad ?? '',
    responsableId: actividad?.responsableId ?? responsableFijo ?? responsables?.[0]?.value ?? '',
    meta: actividad?.meta ?? '',
    problematica: actividad?.problematica ?? '',
    objetivo: actividad?.objetivo ?? '',
  });
  const [semestre, setSemestre] = useState<Semestre>(
    mesesActuales[0] ? semestreDeMes(mesesActuales[0]) : semestreInicial,
  );
  const [meses, setMeses] = useState<number[]>(mesesActuales);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const seguidos = sonSeguidos(meses);
  const faltaMes = meses.length === 0;
  const cortados = !faltaMes && !seguidos && !guardarMeses;

  function elegirSemestre(nuevo: Semestre) {
    setSemestre(nuevo);
    setMeses((actuales) => actuales.filter((m) => semestreDeMes(m) === nuevo));
  }

  function alternar(mes: number) {
    setMeses((actuales) =>
      actuales.includes(mes)
        ? actuales.filter((m) => m !== mes)
        : [...actuales, mes].sort((a, b) => a - b),
    );
  }

  async function guardar(evento: FormEvent) {
    evento.preventDefault();
    if (faltaMes || cortados || !datos.actividad.trim() || !datos.responsableId) return;
    setOcupado(true);
    setError('');
    try {
      const { inicio, fin } = fechasDeMeses(anio, meses);
      const resultado = await mutarSistema<{ id: string }>(
        actividad ? `plan/${encodeURIComponent(actividad.id)}` : 'plan',
        actividad ? 'PUT' : 'POST',
        {
          version: actividad?.version ?? 0,
          ...datos,
          fechaInicio: inicio,
          fechaFin: fin,
          evidencia: actividad?.evidencia ?? '',
          aprobacion: actividad?.aprobacion ?? '',
          avance: actividad?.avance ?? 0,
          estado: actividad?.estado ?? 'planificada',
          alcance,
        },
      );
      // Si antes tenía meses movidos, o los nuevos no son seguidos, el plan guarda los meses exactos.
      const movidos = actividad
        ? mesesActuales.join() !== mesesDeFechas(actividad.fechaInicio, actividad.fechaFin).join()
        : false;
      if (guardarMeses && (!seguidos || movidos))
        await guardarMeses(`act-${resultado?.id ?? actividad?.id ?? ''}`, meses);
      notifySaved(actividad ? 'Actividad actualizada.' : 'Actividad programada.');
      onGuardado();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se guardó la actividad.');
    } finally {
      setOcupado(false);
    }
  }

  const titulo = actividad ? 'Editar actividad' : 'Programar actividad';
  return (
    <Sheet
      title={titulo}
      description={
        alcance === 'escuela'
          ? `Plan de Acción Tutorial ${anio} · toda la escuela`
          : `Con tus tutorados · ${anio}`
      }
      onClose={onCerrar}
      className="coord-form-sheet"
    >
      <form className="stack pat-form" onSubmit={(e) => void guardar(e)} aria-busy={ocupado}>
        <fieldset className="stack" disabled={ocupado}>
          <legend className="sr-only">{titulo}</legend>
          <div className="field">
            <label htmlFor={`${id}-actividad`}>Actividad</label>
            <input
              id={`${id}-actividad`}
              className="input"
              required
              maxLength={1000}
              placeholder={
                alcance === 'escuela'
                  ? 'Ej.: Jornada de integración de ingresantes'
                  : 'Ej.: Taller de hábitos de estudio'
              }
              value={datos.actividad}
              onChange={(e) => setDatos((d) => ({ ...d, actividad: e.target.value }))}
            />
          </div>
          {responsables && (
            <SearchableSelect
              label="Responsable"
              placeholder="Buscar docente"
              options={responsables}
              value={datos.responsableId}
              onChange={(responsableId) => setDatos((d) => ({ ...d, responsableId }))}
              autoFocus={false}
              required
              tipoResultado="docente"
            />
          )}
          <div className="field">
            <span className="pat-form__etiqueta" id={`${id}-semestre`}>
              Semestre
            </span>
            <div className="segmented" role="group" aria-labelledby={`${id}-semestre`}>
              {(['I', 'II'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={semestre === s}
                  onClick={() => elegirSemestre(s)}
                >
                  {anio}-{s} · {s === 'I' ? 'marzo a julio' : 'agosto a diciembre'}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <span className="pat-form__etiqueta" id={`${id}-meses`}>
              Meses en que se ejecuta
            </span>
            <div className="pat-form__meses" role="group" aria-labelledby={`${id}-meses`}>
              {MESES[semestre].map(([m, mes]) => (
                <button
                  key={m}
                  type="button"
                  className="chip"
                  aria-pressed={meses.includes(m)}
                  onClick={() => alternar(m)}
                >
                  {mes}
                </button>
              ))}
            </div>
            {cortados && (
              <span className="field__error" role="alert">
                Marca meses seguidos: la actividad va del primer al último mes.
              </span>
            )}
          </div>
          <div className="field">
            <label htmlFor={`${id}-meta`}>
              Meta <span className="pat-form__opcional">(opcional)</span>
            </label>
            <input
              id={`${id}-meta`}
              className="input"
              maxLength={1000}
              placeholder="Ej.: 100 % de los ingresantes"
              value={datos.meta}
              onChange={(e) => setDatos((d) => ({ ...d, meta: e.target.value }))}
            />
          </div>
          <details className="pat-form__informe">
            <summary>Datos para el informe del semestre (opcional)</summary>
            <div className="stack">
              {(
                [
                  ['problematica', 'Problemática que atiende'],
                  ['objetivo', 'Objetivo'],
                ] as const
              ).map(([clave, etiqueta]) => (
                <div className="field" key={clave}>
                  <label htmlFor={`${id}-${clave}`}>{etiqueta}</label>
                  <textarea
                    id={`${id}-${clave}`}
                    className="textarea"
                    rows={2}
                    maxLength={1000}
                    value={datos[clave]}
                    onChange={(e) => setDatos((d) => ({ ...d, [clave]: e.target.value }))}
                  />
                </div>
              ))}
            </div>
          </details>
        </fieldset>
        {error && (
          <Alert tone="riesgo" title="No se guardó">
            {error}
          </Alert>
        )}
        <div className="ui-row ui-row--between ui-row--wrap">
          <button type="button" className="btn btn-falcon-default" onClick={onCerrar}>
            Cancelar
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={ocupado || faltaMes || cortados || !datos.responsableId}
          >
            {ocupado ? 'Guardando…' : actividad ? 'Guardar cambios' : 'Programar'}
          </button>
        </div>
      </form>
      {actividad?.estado === 'planificada' && actividad.avance === 0 && (
        <div className="pat-form__eliminar">
          <EliminarPersistente
            etiqueta="Eliminar actividad"
            eliminar={() =>
              mutarSistema(
                `plan/${encodeURIComponent(actividad.id)}?version=${actividad.version}`,
                'DELETE',
              )
            }
            alEliminar={onGuardado}
          />
        </div>
      )}
    </Sheet>
  );
}
