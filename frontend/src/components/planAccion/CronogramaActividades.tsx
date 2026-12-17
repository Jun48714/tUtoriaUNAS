import { useState } from 'react';
import { guardarMesesPlan } from '../../services/apiPlanAccion';
import { useAuth } from '../../hooks/useAuth';
import { useRefrescarPlan } from '../../hooks/usePlanAccion';
import { useSistema } from '../../hooks/useSistema';
import { notifySaved } from '../../utils/operationFeedback';
import type { ActividadPat, PlanAccion } from '../../types/planAccion';
import type { OpcionResponsable } from './FormActividadPlan';
import { Alert } from '../ui/Alert';
import { Card, CardBody, CardHead } from '../ui/Card';
import { Plus, Save } from '../ui/icons';
import { FormActividadPlan } from './FormActividadPlan';
import { TablaCronograma } from './TablaCronograma';
import { LIMITE_COORDINADOR } from './meses';
import type { Semestre } from './meses';

const clave = (actividad: ActividadPat) => actividad.clave ?? '';
const idDe = (claveActividad: string) => claveActividad.replace(/^act-/, '');
const ETIQUETAS: Record<ActividadPat['origen'], string | undefined> = {
  institucional: undefined,
  escuela: 'Propia de la escuela',
  tutor: 'Del tutor con sus tutorados',
};

/**
 * Cronograma anual del Plan de Acción Tutorial (cuadros 01 y 02): lo programa la Comisión, es decir, el tutor
 * coordinador de la escuela (o la administración con la escuela elegida). Las actividades institucionales vienen de la
 * plantilla y solo cambian sus meses; las propias de la escuela se programan, editan y eliminan aquí; las de cada tutor
 * con sus tutorados se muestran tal como él las programó.
 */
export function CronogramaActividades({ plan }: { plan: PlanAccion }) {
  const { user } = useAuth();
  const sistema = useSistema();
  const refrescar = useRefrescarPlan();
  const filas = plan.actividades.filter((a) => a.clave);
  const [borrador, setBorrador] = useState<Record<string, number[]>>(() =>
    Object.fromEntries(filas.map((a) => [clave(a), a.meses])),
  );
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [formulario, setFormulario] = useState<{ clave?: string; semestre: Semestre } | null>(null);
  const mesesDe = (a: ActividadPat) => borrador[clave(a)] ?? a.meses;
  const cambios = Object.fromEntries(
    filas.filter((a) => mesesDe(a).join() !== a.meses.join()).map((a) => [clave(a), mesesDe(a)]),
  );
  const hayCambios = Object.keys(cambios).length > 0;
  const sinMeses = Object.values(cambios).some((m) => m.length === 0);
  const propias = sistema?.actividadesPlan ?? [];

  // Responsables posibles: los docentes tutores del plan; el tutor coordinador, primero.
  const yo = user?.role === 'tutor' ? (user.personaId ?? '') : '';
  const responsables: OpcionResponsable[] = [
    ...(yo ? [{ value: yo, label: user?.name ?? 'Yo', description: 'Tutor coordinador' }] : []),
    ...plan.tutores
      .filter((t) => t.id !== yo)
      .map((t) => ({ value: t.id, label: t.nombre, description: t.correo })),
  ];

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

  // El tutor coordinador programa hasta 5 de la escuela por año; la administración, sin límite.
  const conLimite = user?.role === 'tutor';
  const mias = propias.filter(
    (a) =>
      a.alcance === 'escuela' && a.creadoPor === yo && a.fechaInicio.startsWith(`${plan.anio}-`),
  ).length;
  const enLimite = conLimite && mias >= LIMITE_COORDINADOR;
  const descripcion =
    'Tablas 1 y 2 del plan: institucionales, propias de la escuela y las de cada tutor con sus tutorados.' +
    (conLimite ? ` Programaste ${mias} de ${LIMITE_COORDINADOR} actividades de la escuela.` : '');

  const enEdicion = formulario?.clave
    ? filas.find((a) => clave(a) === formulario.clave)
    : undefined;
  const persistida = formulario?.clave
    ? propias.find((a) => a.id === idDe(formulario.clave ?? ''))
    : undefined;

  return (
    <Card>
      <CardHead
        title={`Cronograma de actividades ${plan.anio}`}
        description={descripcion}
        actions={
          <>
            <button
              type="button"
              className="btn btn-falcon-default pat-boton"
              disabled={ocupado || !hayCambios || sinMeses}
              onClick={() => void guardar()}
            >
              <Save aria-hidden="true" />
              {ocupado ? 'Guardando…' : 'Guardar meses'}
            </button>
            <button
              type="button"
              className="btn btn-primary pat-boton"
              disabled={enLimite}
              title={
                enLimite ? `Llegaste al máximo de ${LIMITE_COORDINADOR} actividades.` : undefined
              }
              onClick={() => setFormulario({ semestre: 'I' })}
            >
              <Plus aria-hidden="true" />
              Programar actividad
            </button>
          </>
        }
      />
      <CardBody>
        <fieldset className="pat-crono" disabled={ocupado}>
          <legend className="sr-only">Meses de ejecución de las actividades del plan</legend>
          {(['I', 'II'] as const).map((semestre) => (
            <TablaCronograma
              key={semestre}
              anio={plan.anio}
              semestre={semestre}
              filas={filas
                .filter((a) => a.semestre === semestre)
                .map((a) => ({
                  clave: clave(a),
                  actividad: a.actividad,
                  responsable: a.responsable,
                  meses: mesesDe(a),
                  etiqueta: ETIQUETAS[a.origen],
                  editable: a.origen === 'escuela' && propias.some((p) => p.id === idDe(clave(a))),
                  fija: a.origen === 'tutor',
                }))}
              alternar={alternar}
              editar={(c) => setFormulario({ clave: c, semestre })}
              agregar={(s) => setFormulario({ semestre: s })}
              agregarBloqueado={enLimite}
            />
          ))}
        </fieldset>
        {hayCambios && !sinMeses && (
          <Alert tone="info" title="Meses sin guardar">
            Pulsa «Guardar meses» para llevarlos al plan.
          </Alert>
        )}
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
      {formulario && (
        <FormActividadPlan
          key={formulario.clave ?? `nueva-${formulario.semestre}`}
          anio={plan.anio}
          alcance="escuela"
          actividad={persistida}
          meses={enEdicion?.meses}
          semestre={formulario.semestre}
          responsables={responsables}
          guardarMeses={async (c, meses) => {
            await guardarMesesPlan(plan.anio, plan.version, { [c]: meses });
          }}
          onCerrar={() => setFormulario(null)}
          onGuardado={() => {
            setFormulario(null);
            void refrescar();
          }}
        />
      )}
    </Card>
  );
}
