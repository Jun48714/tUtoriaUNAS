import { useState } from 'react';
import { Link } from 'react-router-dom';
import { guardarMesesPlan } from '../../services/apiPlanAccion';
import { useRefrescarPlan } from '../../hooks/usePlanAccion';
import { notifySaved } from '../../utils/operationFeedback';
import type { ActividadPat, PlanAccion } from '../../types/planAccion';
import { Alert } from '../ui/Alert';
import { Card, CardBody, CardHead } from '../ui/Card';
import { Pencil, Save } from '../ui/icons';
import { MESES } from './meses';

const clave = (actividad: ActividadPat) => actividad.clave ?? '';

/** La Comisión marca en qué meses se ejecuta cada actividad: las X de los cuadros 01 y 02 del plan. */
export function EditorMeses({
  plan,
  enlaceActividades,
}: {
  plan: PlanAccion;
  enlaceActividades?: boolean;
}) {
  const refrescar = useRefrescarPlan();
  const filas = plan.actividades.filter((a) => a.clave);
  const [borrador, setBorrador] = useState<Record<string, number[]>>(() =>
    Object.fromEntries(filas.map((a) => [clave(a), a.meses])),
  );
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const mesesDe = (a: ActividadPat) => borrador[clave(a)] ?? a.meses;
  const cambios = Object.fromEntries(
    filas.filter((a) => mesesDe(a).join() !== a.meses.join()).map((a) => [clave(a), mesesDe(a)]),
  );
  const hayCambios = Object.keys(cambios).length > 0;
  const sinMeses = Object.values(cambios).some((m) => m.length === 0);

  function alternar(id: string, mes: number) {
    setBorrador((b) => {
      const actuales = b[id] ?? [];
      return {
        ...b,
        [id]: actuales.includes(mes)
          ? actuales.filter((m) => m !== mes)
          : [...actuales, mes].sort((x, y) => x - y),
      };
    });
  }

  async function guardar() {
    setOcupado(true);
    setError('');
    try {
      await guardarMesesPlan(plan.anio, plan.version, cambios);
      await refrescar();
      notifySaved('Meses guardados.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se guardaron los meses.');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Card>
      <CardHead
        title="Meses de las actividades"
        description="Marca los meses en que se ejecuta cada actividad. Las institucionales siguen la plantilla hasta que las cambies; las propias de la escuela parten de sus fechas."
        actions={
          <>
            {enlaceActividades && (
              <Link className="btn btn-falcon-default" to="/coordinacion/plan">
                <Pencil aria-hidden="true" />
                Editar actividades
              </Link>
            )}
            <button
              type="button"
              className="btn btn-primary pat-boton"
              disabled={ocupado || !hayCambios || sinMeses}
              onClick={() => void guardar()}
            >
              <Save aria-hidden="true" />
              {ocupado ? 'Guardando…' : 'Guardar meses'}
            </button>
          </>
        }
      />
      <CardBody>
        <fieldset className="pat-meses" disabled={ocupado}>
          <legend className="sr-only">Meses de ejecución de las actividades del plan</legend>
          {(['I', 'II'] as const).map((semestre) => (
            <div key={semestre} className="pat-meses__grupo">
              <h3>Semestre {semestre}</h3>
              {filas
                .filter((a) => a.semestre === semestre)
                .map((a) => (
                  <div key={clave(a)} className="pat-meses__fila">
                    <span>
                      {a.actividad}
                      {a.origen === 'escuela' && (
                        <em className="pat-meses__origen">Propia de la escuela</em>
                      )}
                    </span>
                    <span className="pat-meses__checks">
                      {MESES[semestre].map(([m, mes]) => (
                        <label key={m}>
                          <input
                            type="checkbox"
                            aria-label={`${a.actividad}: ${mes}`}
                            checked={mesesDe(a).includes(m)}
                            onChange={() => alternar(clave(a), m)}
                          />
                          {mes}
                        </label>
                      ))}
                    </span>
                  </div>
                ))}
            </div>
          ))}
        </fieldset>
        {sinMeses && (
          <Alert tone="alerta" title="Falta un mes">
            Cada actividad debe tener al menos un mes marcado.
          </Alert>
        )}
        {error && (
          <Alert tone="riesgo" title="No se guardó">
            {error}
          </Alert>
        )}
      </CardBody>
    </Card>
  );
}
