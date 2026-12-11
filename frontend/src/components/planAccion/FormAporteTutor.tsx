import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { Alert } from '../ui/Alert';
import { Save } from '../ui/icons';
import { useRefrescarPlan } from '../../hooks/usePlanAccion';
import { ApiError } from '../../services/apiClient';
import { guardarMiAporte } from '../../services/apiPlanAccion';
import { notifySaved } from '../../utils/operationFeedback';
import { DIAS_ATENCION } from '../../types/planAccion';
import type { AportePat, DatosAportePat } from '../../types/planAccion';

type Campo = keyof DatosAportePat;

function validar(d: DatosAportePat): Partial<Record<Campo, string>> {
  const errores: Partial<Record<Campo, string>> = {};
  if (!/^\d{8}$/.test(d.dni)) errores.dni = 'El DNI debe tener 8 dígitos.';
  if (!Number.isInteger(d.horasSemanales) || d.horasSemanales < 1 || d.horasSemanales > 20)
    errores.horasSemanales = 'Indica entre 1 y 20 horas.';
  if (!d.dia) errores.dia = 'Elige el día de atención.';
  if (!d.horaInicio || !d.horaFin || d.horaFin <= d.horaInicio)
    errores.horaFin = 'La hora de fin debe ser posterior a la de inicio.';
  if (d.lugar.trim().length < 3) errores.lugar = 'Indica la oficina, el aula o el enlace.';
  return errores;
}

/** Lo único que el plan no puede deducir del sistema: DNI y horario de atención del tutor. */
export function FormAporteTutor({ aporte, alGuardar }: { aporte: AportePat; alGuardar?(): void }) {
  const id = useId();
  const refrescar = useRefrescarPlan();
  const [datos, setDatos] = useState<DatosAportePat>({
    dni: aporte.dni ?? '',
    horasSemanales: aporte.horasSemanales ?? 2,
    dia: aporte.dia ?? '',
    horaInicio: aporte.horaInicio ?? '',
    horaFin: aporte.horaFin ?? '',
    lugar: aporte.lugar ?? '',
  });
  const [errores, setErrores] = useState<Partial<Record<Campo, string>>>({});
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const cambiar = <K extends Campo>(campo: K, valor: DatosAportePat[K]) => {
    setDatos((d) => ({ ...d, [campo]: valor }));
    setErrores((e) => ({ ...e, [campo]: undefined }));
  };

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    const locales = validar(datos);
    setErrores(locales);
    setError('');
    if (Object.keys(locales).length > 0) return;
    setOcupado(true);
    try {
      await guardarMiAporte(aporte.anio, aporte.version, { ...datos, lugar: datos.lugar.trim() });
      await refrescar();
      notifySaved('Tus datos del plan quedaron registrados.');
      alGuardar?.();
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.errors).length > 0) {
        setErrores(
          Object.fromEntries(Object.entries(e.errors).map(([k, v]) => [k, v[0]])) as Partial<
            Record<Campo, string>
          >,
        );
      }
      setError(e instanceof Error ? e.message : 'No se pudieron guardar tus datos.');
    } finally {
      setOcupado(false);
    }
  }

  const campo = (nombre: Campo) => ({
    id: `${id}-${nombre}`,
    'aria-invalid': Boolean(errores[nombre]),
    'aria-describedby': errores[nombre] ? `${id}-${nombre}-error` : undefined,
  });
  const mensaje = (nombre: Campo) =>
    errores[nombre] && (
      <span className="field__error" id={`${id}-${nombre}-error`}>
        {errores[nombre]}
      </span>
    );

  return (
    <form className="stack pat-aporte" onSubmit={(e) => void enviar(e)} noValidate>
      <fieldset disabled={ocupado} className="pat-aporte__campos">
        <legend className="sr-only">Datos para el cuadro de docentes tutores</legend>
        <div className="field">
          <label htmlFor={`${id}-dni`}>
            DNI <span className="field__required">*</span>
          </label>
          <input
            {...campo('dni')}
            className="input"
            inputMode="numeric"
            autoComplete="off"
            maxLength={8}
            value={datos.dni}
            onChange={(e) => cambiar('dni', e.target.value.replace(/\D/g, ''))}
          />
          {mensaje('dni')}
        </div>
        <div className="field">
          <label htmlFor={`${id}-horasSemanales`}>Horas semanales</label>
          <input
            {...campo('horasSemanales')}
            className="input"
            type="number"
            min={1}
            max={20}
            value={datos.horasSemanales}
            onChange={(e) => cambiar('horasSemanales', Number(e.target.value))}
          />
          {mensaje('horasSemanales')}
        </div>
        <div className="field">
          <label htmlFor={`${id}-dia`}>
            Día de atención <span className="field__required">*</span>
          </label>
          <select
            {...campo('dia')}
            className="select"
            value={datos.dia}
            onChange={(e) => cambiar('dia', e.target.value)}
          >
            <option value="">Elige un día</option>
            {DIAS_ATENCION.map((dia) => (
              <option key={dia}>{dia}</option>
            ))}
          </select>
          {mensaje('dia')}
        </div>
        <div className="field">
          <label htmlFor={`${id}-horaInicio`}>
            Desde <span className="field__required">*</span>
          </label>
          <input
            {...campo('horaInicio')}
            className="input"
            type="time"
            value={datos.horaInicio}
            onChange={(e) => cambiar('horaInicio', e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={`${id}-horaFin`}>
            Hasta <span className="field__required">*</span>
          </label>
          <input
            {...campo('horaFin')}
            className="input"
            type="time"
            value={datos.horaFin}
            onChange={(e) => cambiar('horaFin', e.target.value)}
          />
          {mensaje('horaFin')}
        </div>
        <div className="field pat-aporte__lugar">
          <label htmlFor={`${id}-lugar`}>
            Lugar de atención <span className="field__required">*</span>
          </label>
          <input
            {...campo('lugar')}
            className="input"
            maxLength={200}
            placeholder="Oficina, aula o enlace"
            value={datos.lugar}
            onChange={(e) => cambiar('lugar', e.target.value)}
          />
          {mensaje('lugar')}
        </div>
      </fieldset>

      {error && (
        <Alert tone="riesgo" title="No se guardaron tus datos">
          {error}
        </Alert>
      )}
      <div className="ui-row pat-aporte__pie">
        <button type="submit" className="btn btn-primary" disabled={ocupado}>
          <Save aria-hidden="true" />
          {ocupado ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </form>
  );
}
