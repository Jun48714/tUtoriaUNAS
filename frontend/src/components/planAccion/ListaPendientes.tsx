import { Check, CircleDashed } from '../ui/icons';
import type { PendientePat } from '../../types/planAccion';

/** Lo que falta del plan: cada requisito con su estado y, si aplica, cuántos van. */
export function ListaPendientes({ pendientes }: { pendientes: PendientePat[] }) {
  return (
    <ul className="pat-pendientes" aria-label="Lo que falta para completar el plan">
      {pendientes.map((p) => (
        <li key={p.id} className={p.completo ? 'pat-pendiente--ok' : undefined}>
          {p.completo ? <Check aria-hidden="true" /> : <CircleDashed aria-hidden="true" />}
          <span>
            {p.titulo}
            <span className="sr-only">{p.completo ? ' (completo)' : ' (pendiente)'}</span>
          </span>
          {p.total > 1 && (
            <span className="pat-pendiente__cifra">
              {p.avance} de {p.total}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
