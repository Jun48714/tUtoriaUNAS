import { useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { useRefrescarPlan } from '../../hooks/usePlanAccion';
import { useSistema } from '../../hooks/useSistema';
import { Card, CardBody, CardHead } from '../ui/Card';
import { Plus } from '../ui/icons';
import { FormActividadPlan } from './FormActividadPlan';
import { TablaCronograma } from './TablaCronograma';
import { LIMITE_TUTOR, mesesDeFechas, semestreDeMes } from './meses';
import type { Semestre } from './meses';

/**
 * Actividades que el docente tutor programa con sus tutorados para el año del plan, con la misma vista de cuadros
 * por semestre que el plan de la escuela. También figuran en el Plan de Acción Tutorial anual de la escuela.
 */
export function ActividadesPropias({ anio }: { anio: number }) {
  const { user } = useAuth();
  const sistema = useSistema();
  const refrescar = useRefrescarPlan();
  const [formulario, setFormulario] = useState<{ id?: string; semestre: Semestre } | null>(null);
  const yo = user?.personaId ?? '';
  const actividades = (sistema?.actividadesPlan ?? []).filter(
    (a) =>
      a.alcance === 'tutorados' && a.responsableId === yo && a.fechaInicio.startsWith(`${anio}-`),
  );
  const filas = actividades.map((a) => ({
    clave: a.id,
    actividad: a.actividad,
    meses: mesesDeFechas(a.fechaInicio, a.fechaFin),
    editable: true,
  }));
  const seleccionada = actividades.find((a) => a.id === formulario?.id);
  // Hasta 3 por año: cuentan las que programó él (no las que la administración le asignó).
  const mias = actividades.filter((a) => a.creadoPor === yo).length;
  const enLimite = mias >= LIMITE_TUTOR;

  return (
    <Card>
      <CardHead
        title={`Actividades con mis tutorados ${anio}`}
        description={
          actividades.length === 0
            ? `Aún no programas actividades con tus tutorados. Puedes programar hasta ${LIMITE_TUTOR}; también figuran en el plan anual de la escuela.`
            : `Programaste ${mias} de ${LIMITE_TUTOR}. También figuran en el plan anual de la escuela.`
        }
        actions={
          <button
            type="button"
            className="btn btn-primary pat-boton"
            disabled={enLimite}
            title={enLimite ? `Llegaste al máximo de ${LIMITE_TUTOR} actividades.` : undefined}
            onClick={() => setFormulario({ semestre: 'I' })}
          >
            <Plus aria-hidden="true" />
            Programar actividad
          </button>
        }
      />
      <CardBody>
        <div className="pat-crono">
          {(['I', 'II'] as const).map((semestre) => (
            <TablaCronograma
              key={semestre}
              anio={anio}
              semestre={semestre}
              filas={filas.filter((f) => semestreDeMes(f.meses[0] ?? 3) === semestre)}
              conResponsable={false}
              editar={(id) => setFormulario({ id, semestre })}
              agregar={(s) => setFormulario({ semestre: s })}
              agregarBloqueado={enLimite}
            />
          ))}
        </div>
      </CardBody>
      {formulario && (
        <FormActividadPlan
          key={formulario.id ?? `nueva-${formulario.semestre}`}
          anio={anio}
          alcance="tutorados"
          actividad={seleccionada}
          semestre={formulario.semestre}
          responsableFijo={yo}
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
