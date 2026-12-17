import { Pencil, Plus } from '../ui/icons';
import { MESES } from './meses';
import type { Semestre } from './meses';

export interface FilaCronograma {
  clave: string;
  actividad: string;
  responsable?: string;
  meses: number[];
  /** Etiqueta corta junto al nombre («Institucional», «Propia»). */
  etiqueta?: string;
  editable?: boolean;
  /** Sus X no se marcan aquí aunque la tabla lo permita (la actividad de un tutor sigue sus fechas). */
  fija?: boolean;
}

/**
 * Un cuadro del plan (01: marzo–julio; 02: agosto–diciembre) con las X de cada mes. Con `alternar`, las X se
 * marcan ahí mismo; sin él, solo se muestran.
 */
export function TablaCronograma({
  anio,
  semestre,
  filas,
  conResponsable = true,
  alternar,
  editar,
  agregar,
  agregarBloqueado = false,
}: {
  anio: number;
  semestre: Semestre;
  filas: FilaCronograma[];
  conResponsable?: boolean;
  alternar?(clave: string, mes: number): void;
  editar?(clave: string): void;
  agregar?(semestre: Semestre): void;
  /** Llegó al límite de actividades del año. */
  agregarBloqueado?: boolean;
}) {
  const meses = MESES[semestre];
  return (
    <section className="pat-crono__semestre" aria-label={`Semestre ${anio}-${semestre}`}>
      <div className="pat-crono__cabecera">
        <h3>
          Semestre {anio}-{semestre}
        </h3>
        <span>{semestre === 'I' ? 'Marzo a julio' : 'Agosto a diciembre'}</span>
      </div>
      <div className="pat-crono__tabla">
        <table>
          <thead>
            <tr>
              <th scope="col">Actividad</th>
              {conResponsable && <th scope="col">Responsable</th>}
              {meses.map(([m, mes]) => (
                <th key={m} scope="col" className="pat-crono__mes">
                  {mes}
                </th>
              ))}
              {editar && (
                <th scope="col" className="pat-crono__accion">
                  <span className="sr-only">Acciones</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {filas.length === 0 && (
              <tr>
                <td colSpan={meses.length + 3} className="pat-crono__vacio">
                  Sin actividades en este semestre.
                </td>
              </tr>
            )}
            {filas.map((fila) => (
              <tr key={fila.clave}>
                <td className="pat-crono__actividad">
                  <strong>{fila.actividad}</strong>
                  {fila.etiqueta && (
                    <span
                      className={`pat-crono__etiqueta${fila.editable ? ' pat-crono__etiqueta--propia' : ''}`}
                    >
                      {fila.etiqueta}
                    </span>
                  )}
                </td>
                {conResponsable && <td className="pat-crono__responsable">{fila.responsable}</td>}
                {meses.map(([m, mes]) => {
                  const marcado = fila.meses.includes(m);
                  return (
                    <td key={m} className="pat-crono__mes">
                      {alternar && !fila.fija ? (
                        <label className="pat-x" title={`${fila.actividad}: ${mes}`}>
                          <input
                            type="checkbox"
                            aria-label={`${fila.actividad}: ${mes}`}
                            checked={marcado}
                            onChange={() => alternar(fila.clave, m)}
                          />
                          <span aria-hidden="true">X</span>
                        </label>
                      ) : (
                        <span
                          className={`pat-x pat-x--fija${marcado ? ' pat-x--marcada' : ''}`}
                          aria-label={marcado ? `Se ejecuta en ${mes}` : undefined}
                        >
                          {marcado ? 'X' : ''}
                        </span>
                      )}
                    </td>
                  );
                })}
                {editar && (
                  <td className="pat-crono__accion">
                    {fila.editable && (
                      <button
                        type="button"
                        className="btn btn-falcon-default btn-sm"
                        aria-label={`Editar ${fila.actividad}`}
                        onClick={() => editar(fila.clave)}
                      >
                        <Pencil aria-hidden="true" />
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {agregar && (
        <button
          type="button"
          className="btn btn-link pat-crono__agregar"
          disabled={agregarBloqueado}
          onClick={() => agregar(semestre)}
        >
          <Plus aria-hidden="true" /> Agregar actividad al semestre {semestre}
        </button>
      )}
    </section>
  );
}
