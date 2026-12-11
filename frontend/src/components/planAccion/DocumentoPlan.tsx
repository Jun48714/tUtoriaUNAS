import type { ReactNode } from 'react';
import type { ActividadPat, PlanAccion } from '../../types/planAccion';

const MESES: Record<'I' | 'II', [number, string][]> = {
  I: [
    [3, 'Mar'],
    [4, 'Abr'],
    [5, 'May'],
    [6, 'Jun'],
    [7, 'Jul'],
  ],
  II: [
    [8, 'Ago'],
    [9, 'Set'],
    [10, 'Oct'],
    [11, 'Nov'],
    [12, 'Dic'],
  ],
};

/** Mismo formato que la exportación Word: "## " título de nivel 2, "- " viñeta y "  - " viñeta anidada. */
export function TextoPlan({ texto }: { texto: string }) {
  const bloques: ReactNode[] = [];
  let vinetas: { texto: string; hijos: string[] }[] = [];
  const cerrarLista = () => {
    if (vinetas.length === 0) return;
    const items = vinetas;
    bloques.push(
      <ul key={`ul-${bloques.length}`}>
        {items.map((v, i) => (
          <li key={i}>
            {v.texto}
            {v.hijos.length > 0 && (
              <ul>
                {v.hijos.map((h, j) => (
                  <li key={j}>{h}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>,
    );
    vinetas = [];
  };
  texto.split('\n').forEach((linea, i) => {
    if (!linea.trim()) return;
    if (linea.startsWith('  - ')) {
      const ultimo = vinetas.at(-1);
      if (ultimo) ultimo.hijos.push(linea.slice(4).trim());
      else vinetas.push({ texto: linea.slice(4).trim(), hijos: [] });
      return;
    }
    if (linea.startsWith('- ')) {
      vinetas.push({ texto: linea.slice(2).trim(), hijos: [] });
      return;
    }
    cerrarLista();
    if (linea.startsWith('## ')) bloques.push(<h3 key={i}>{linea.slice(3).trim()}</h3>);
    else bloques.push(<p key={i}>{linea.trim()}</p>);
  });
  cerrarLista();
  return <>{bloques}</>;
}

/** Tabla en formato APA 7: «Tabla N» en negrita, título en cursiva, solo líneas horizontales y nota. */
function TablaApa({
  numero,
  titulo,
  nota,
  children,
}: {
  numero: number;
  titulo: string;
  nota: string;
  children: ReactNode;
}) {
  return (
    <figure className="pat-doc__tabla-apa">
      <figcaption>
        <strong>Tabla {numero}</strong>
        <em>{titulo}</em>
      </figcaption>
      <div className="pat-doc__tabla">
        <table>{children}</table>
      </div>
      <p className="pat-doc__nota">
        <em>Nota.</em> {nota}
      </p>
    </figure>
  );
}

function FilasActividades({ semestre, filas }: { semestre: 'I' | 'II'; filas: ActividadPat[] }) {
  return (
    <>
      <thead>
        <tr>
          <th scope="col">Actividad</th>
          <th scope="col">Responsable</th>
          {MESES[semestre].map(([, mes]) => (
            <th key={mes} scope="col" className="pat-doc__centro">
              {mes}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {filas.map((a, i) => (
          <tr key={i}>
            <td>
              {a.actividad}
              {a.detalle && <em className="pat-doc__detalle">{a.detalle}</em>}
            </td>
            <td>{a.responsable}</td>
            {MESES[semestre].map(([m, mes]) => (
              <td key={m} className="pat-doc__centro">
                {a.meses.includes(m) ? <span aria-label={`Se ejecuta en ${mes}`}>X</span> : null}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </>
  );
}

/** Vista previa con el mismo contenido y formato APA del Word; también es la versión imprimible (PDF). */
export function DocumentoPlan({ plan }: { plan: PlanAccion }) {
  const especificas = plan.secciones.find((s) => s.clave === 'actividadesEspecificas');
  const secciones = plan.secciones.filter((s) => s !== especificas);
  // Tablas en el orden del documento: 1–2 actividades, 3 horario de tutores, 4+ tutorados.
  return (
    <article className="pat-doc" aria-label={`Plan de Acción Tutorial ${plan.anio}`}>
      <header className="pat-doc__portada">
        <p className="pat-doc__institucion">Universidad Nacional Agraria de la Selva</p>
        <h2>
          Plan de Acción Tutorial <span>{plan.anio}</span>
        </h2>
        <p className="pat-doc__unidad">{plan.unidad}</p>
        {plan.facultad && <p className="pat-doc__facultad">{plan.facultad}</p>}
      </header>
      {secciones.map((s) => (
        <section key={s.clave} className="pat-doc__seccion" id={`pat-${s.clave}`}>
          <h2>{s.titulo}</h2>
          <TextoPlan texto={s.texto} />
          {s.clave === 'actividades' && (
            <>
              <h3>Actividades generales</h3>
              {(['I', 'II'] as const).map((sem, i) => (
                <TablaApa
                  key={sem}
                  numero={i + 1}
                  titulo={`Actividades programadas para el semestre ${plan.anio}-${sem}`}
                  nota="X indica el mes en que se ejecuta la actividad."
                >
                  <FilasActividades
                    semestre={sem}
                    filas={plan.actividades.filter((a) => a.semestre === sem)}
                  />
                </TablaApa>
              ))}
              {especificas && (
                <>
                  <h3>{especificas.titulo}</h3>
                  <TextoPlan texto={especificas.texto} />
                </>
              )}
            </>
          )}
          {s.clave === 'horario' && (
            <TablaApa
              numero={3}
              titulo={`Horario de atención de los docentes tutores de la ${plan.unidad}`}
              nota="Horas = horas pedagógicas semanales de atención. Datos registrados por cada docente tutor."
            >
              <thead>
                <tr>
                  <th scope="col" className="pat-doc__centro">
                    N.°
                  </th>
                  <th scope="col">DNI</th>
                  <th scope="col">Docente tutor</th>
                  <th scope="col">Correo institucional</th>
                  <th scope="col" className="pat-doc__centro">
                    Horas
                  </th>
                  <th scope="col">Día</th>
                  <th scope="col">Hora</th>
                  <th scope="col">Lugar</th>
                </tr>
              </thead>
              <tbody>
                {plan.tutores.map((t, i) => (
                  <tr key={t.id} className={t.completo ? undefined : 'pat-doc__falta'}>
                    <td className="pat-doc__centro">{i + 1}</td>
                    <td className="pat-mono">{t.dni ?? '—'}</td>
                    <td>{t.nombre}</td>
                    <td>{t.correo}</td>
                    <td className="pat-doc__centro">{t.horasSemanales ?? '—'}</td>
                    <td>{t.dia ?? '—'}</td>
                    <td>{t.horario ?? '—'}</td>
                    <td>{t.lugar ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </TablaApa>
          )}
          {s.clave === 'tutorados' && (
            <>
              {plan.tutorados.map((g, i) => (
                <TablaApa
                  key={g.titulo}
                  numero={4 + i}
                  titulo={g.titulo}
                  nota="TCA = total de créditos aprobados. Fuente: padrón académico y asignaciones vigentes."
                >
                  <thead>
                    <tr>
                      <th scope="col" className="pat-doc__centro">
                        N.°
                      </th>
                      <th scope="col">Código</th>
                      <th scope="col">Estudiante</th>
                      <th scope="col" className="pat-doc__centro">
                        TCA
                      </th>
                      <th scope="col">Docente tutor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.estudiantes.map((e, j) => (
                      <tr key={e.codigo}>
                        <td className="pat-doc__centro">{j + 1}</td>
                        <td className="pat-mono">{e.codigo}</td>
                        <td>{e.nombre}</td>
                        <td className="pat-doc__centro">{e.tca ?? '—'}</td>
                        <td className={e.tutor ? undefined : 'pat-doc__sin-tutor'}>
                          {e.tutor ?? 'Por asignar'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </TablaApa>
              ))}
              <h3>Primer año (ingresantes {plan.anio})</h3>
              <p>{plan.ingresantes}</p>
              <h3>
                Estudiantes con riesgo de retiro definitivo (artículo 33 b del Reglamento de
                Estudios)
              </h3>
              <p>
                Esta relación se incorporará cuando el área académica remita los semestres de
                suspensión y el promedio ponderado semestral (PPS) de los estudiantes.
              </p>
            </>
          )}
        </section>
      ))}
    </article>
  );
}
