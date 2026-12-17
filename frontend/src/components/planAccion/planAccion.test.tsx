import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ApiClient from '../../services/apiClient';
import type { AvisoPat, PlanAccion } from '../../types/planAccion';
import { AvisoPlanAccion } from './AvisoPlanAccion';
import { DocumentoPlan } from './DocumentoPlan';
import { CronogramaActividades } from './CronogramaActividades';
import { FormActividadPlan } from './FormActividadPlan';
import { ListaPendientes } from './ListaPendientes';
import { fechasDeMeses, mesesDeFechas, sonSeguidos } from './meses';

// jsdom no implementa el elemento dialog que usa Sheet.
const prototipo = HTMLDialogElement.prototype;
const originales = {
  showModal: Object.getOwnPropertyDescriptor(prototipo, 'showModal'),
  close: Object.getOwnPropertyDescriptor(prototipo, 'close'),
};
beforeAll(() => {
  Object.defineProperty(prototipo, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = true;
    },
  });
  Object.defineProperty(prototipo, 'close', {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = false;
    },
  });
});
afterAll(() => {
  for (const [nombre, descriptor] of Object.entries(originales)) {
    if (descriptor) Object.defineProperty(prototipo, nombre, descriptor);
    else Reflect.deleteProperty(prototipo, nombre);
  }
});

const api = vi.hoisted(() => ({
  avisos: [] as unknown[],
  llamadas: [] as { path: string; method: string; body: unknown }[],
}));
vi.mock('../../services/apiClient', async (original) => ({
  ...(await original<typeof ApiClient>()),
  apiJson: (path: string, method = 'GET', body?: unknown) => {
    api.llamadas.push({ path, method, body });
    if (path.endsWith('/avisos')) return Promise.resolve(api.avisos);
    if (method === 'POST') return Promise.resolve({ id: 'PLAN-NUEVA' });
    if (method === 'PUT') {
      api.avisos = [];
      return Promise.resolve({});
    }
    return Promise.resolve(null);
  },
}));

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { personaId: 'DOC-0423', name: 'Carmen Ríos', role: 'tutor' } }),
}));

const avisoTutor: AvisoPat = {
  id: 'pat-aporte-2027',
  anio: 2027,
  titulo: 'Completa tus datos para el Plan de Acción Tutorial 2027',
  descripcion: 'Solo falta lo que únicamente tú conoces.',
  ruta: '/tutor/plan-accion',
  pendientes: [
    {
      id: 'dni',
      titulo: 'DNI',
      detalle: 'Para el cuadro de docentes tutores.',
      responsable: 'tutor',
      completo: false,
      avance: 0,
      total: 1,
    },
  ],
  aporte: {
    anio: 2027,
    unidad: 'Escuela Profesional de Prueba',
    dni: null,
    horasSemanales: null,
    dia: null,
    horaInicio: null,
    horaFin: null,
    lugar: null,
    version: 0,
    tutorados: [{ codigo: '2024010401', nombre: 'QUISPE, VALERIA', tca: 84, tutor: 'RIOS CARMEN' }],
  },
};

function montar(ruta = '/tutor/dashboard') {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={cliente}>
      <MemoryRouter initialEntries={[ruta]}>
        <AvisoPlanAccion activo />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Aviso del Plan de Acción Tutorial', () => {
  beforeEach(() => {
    api.avisos = [avisoTutor];
    api.llamadas = [];
    sessionStorage.clear();
  });
  afterEach(() => vi.restoreAllMocks());

  it('muestra lo que falta, valida el formulario y se cierra al registrar los datos', async () => {
    montar();
    const dialogo = await screen.findByRole('dialog', { name: avisoTutor.titulo });
    expect(within(dialogo).getAllByText(/\(pendiente\)/)).toHaveLength(1);

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }));
    expect(await within(dialogo).findByText('El DNI debe tener 8 dígitos.')).toBeInTheDocument();
    expect(api.llamadas.some((l) => l.method === 'PUT')).toBe(false);

    fireEvent.change(within(dialogo).getByLabelText(/DNI/), { target: { value: '40000001' } });
    fireEvent.change(within(dialogo).getByLabelText(/Día de atención/), {
      target: { value: 'Martes' },
    });
    fireEvent.change(within(dialogo).getByLabelText(/Desde/), { target: { value: '15:00' } });
    fireEvent.change(within(dialogo).getByLabelText(/Hasta/), { target: { value: '17:00' } });
    fireEvent.change(within(dialogo).getByLabelText(/Lugar de atención/), {
      target: { value: 'Oficina ficticia 1' },
    });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.llamadas.find((l) => l.method === 'PUT')).toMatchObject({
      path: '/api/plan-accion/mi-aporte?anio=2027',
      body: {
        version: 0,
        dni: '40000001',
        horasSemanales: 2,
        dia: 'Martes',
        horaInicio: '15:00',
        horaFin: '17:00',
        lugar: 'Oficina ficticia 1',
      },
    });
  });

  it('«Más tarde» lo oculta durante la sesión', async () => {
    const { unmount } = montar();
    const dialogo = await screen.findByRole('dialog');
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Más tarde' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    unmount();
    montar();
    await waitFor(() =>
      expect(api.llamadas.filter((l) => l.path.endsWith('/avisos'))).toHaveLength(2),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('Actividades desde el aviso', () => {
  beforeEach(() => {
    api.avisos = [
      {
        ...avisoTutor,
        titulo: 'Plan de Acción Tutorial 2027: programa tus actividades',
        pendientes: [
          {
            id: 'actividades',
            titulo: 'Actividades con tus tutorados',
            detalle: 'Aún no programas actividades con tus tutorados para 2027.',
            responsable: 'tutor',
            completo: false,
            avance: 0,
            total: 1,
          },
        ],
        aporte: null,
        actividades: 'tutorados',
      },
    ];
    api.llamadas = [];
    sessionStorage.clear();
  });

  it('solo avisa que faltan actividades y lleva al plan para programarlas', async () => {
    montar();
    const dialogo = await screen.findByRole('dialog', {
      name: 'Plan de Acción Tutorial 2027: programa tus actividades',
    });
    expect(
      within(dialogo).getByText(/Aún no programas actividades con tus tutorados para 2027/),
    ).toBeInTheDocument();
    // Sin formulario de actividades dentro del aviso.
    expect(within(dialogo).queryByLabelText('Actividad')).not.toBeInTheDocument();
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Programar actividades' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

describe('Formulario de una actividad del plan', () => {
  beforeEach(() => {
    api.llamadas = [];
  });

  function abrir(props: Partial<Parameters<typeof FormActividadPlan>[0]> = {}) {
    const alGuardar = vi.fn();
    render(
      <FormActividadPlan
        anio={2027}
        alcance="tutorados"
        responsableFijo="DOC-0423"
        onCerrar={() => undefined}
        onGuardado={alGuardar}
        {...props}
      />,
    );
    return { dialogo: screen.getByRole('dialog'), alGuardar };
  }

  it('el tutor programa con sus tutorados: a su nombre y con fechas de los meses marcados', async () => {
    const { dialogo, alGuardar } = abrir();
    // Es su actividad: no elige responsable.
    expect(within(dialogo).queryByText('Responsable')).not.toBeInTheDocument();
    fireEvent.change(within(dialogo).getByLabelText('Actividad'), {
      target: { value: 'Taller de hábitos de estudio' },
    });
    const programar = within(dialogo).getByRole('button', { name: 'Programar' });
    expect(programar).toBeDisabled();
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Abr' }));
    fireEvent.click(within(dialogo).getByRole('button', { name: 'May' }));
    fireEvent.click(programar);

    await waitFor(() => expect(alGuardar).toHaveBeenCalled());
    expect(api.llamadas.find((l) => l.method === 'POST')).toMatchObject({
      path: '/api/sistema/plan',
      body: {
        actividad: 'Taller de hábitos de estudio',
        responsableId: 'DOC-0423',
        alcance: 'tutorados',
        fechaInicio: '2027-04-01',
        fechaFin: '2027-05-31',
        problematica: '',
        estado: 'planificada',
      },
    });
  });

  it('pide meses seguidos cuando no puede guardar meses sueltos', () => {
    const { dialogo } = abrir();
    fireEvent.change(within(dialogo).getByLabelText('Actividad'), { target: { value: 'Taller' } });
    fireEvent.click(within(dialogo).getByRole('button', { name: /II/ }));
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Ago' }));
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Oct' }));
    expect(within(dialogo).getByRole('alert')).toHaveTextContent('Marca meses seguidos');
    expect(within(dialogo).getByRole('button', { name: 'Programar' })).toBeDisabled();
  });

  it('en la escuela guarda en el plan los meses sueltos de la actividad nueva', async () => {
    const guardarMeses = vi.fn(() => Promise.resolve());
    const { dialogo, alGuardar } = abrir({
      alcance: 'escuela',
      responsableFijo: undefined,
      responsables: [{ value: 'DOC-0421', label: 'Vela Ríos Luis Alberto' }],
      guardarMeses,
    });
    fireEvent.change(within(dialogo).getByLabelText('Actividad'), {
      target: { value: 'Jornada de integración' },
    });
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Mar' }));
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Jun' }));
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Programar' }));

    await waitFor(() => expect(alGuardar).toHaveBeenCalled());
    expect(api.llamadas.find((l) => l.method === 'POST')).toMatchObject({
      body: {
        responsableId: 'DOC-0421',
        alcance: 'escuela',
        fechaInicio: '2027-03-01',
        fechaFin: '2027-06-30',
      },
    });
    expect(guardarMeses).toHaveBeenCalledWith('act-PLAN-NUEVA', [3, 6]);
  });
});

describe('Meses del cronograma', () => {
  it('convierte meses en fechas y fechas en meses del semestre', () => {
    expect(fechasDeMeses(2028, [7, 5])).toEqual({ inicio: '2028-05-01', fin: '2028-07-31' });
    expect(fechasDeMeses(2028, [2])).toEqual({ inicio: '2028-02-01', fin: '2028-02-29' });
    expect(fechasDeMeses(2027, [12])).toEqual({ inicio: '2027-12-01', fin: '2027-12-31' });
    expect(mesesDeFechas('2027-06-10', '2027-09-30')).toEqual([6, 7]);
    expect(mesesDeFechas('2027-09-04', '2028-01-20')).toEqual([9]);
    expect(sonSeguidos([4, 5, 6])).toBe(true);
    expect(sonSeguidos([4, 6])).toBe(false);
    expect(sonSeguidos([])).toBe(false);
  });
});

describe('Aviso en la página del plan', () => {
  beforeEach(() => {
    api.avisos = [avisoTutor];
    api.llamadas = [];
    sessionStorage.clear();
  });

  it('no se muestra encima de la propia página del plan', async () => {
    montar('/tutor/plan-accion');
    await waitFor(() =>
      expect(api.llamadas.filter((l) => l.path.endsWith('/avisos')).length).toBeGreaterThan(0),
    );
    // Deja que la respuesta del aviso llegue y se pinte: en otra ruta ya habría abierto la ventana.
    await act(async () => {
      await new Promise((resolver) => setTimeout(resolver, 50));
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('sí se muestra en cualquier otra página del portal', async () => {
    montar('/tutor/dashboard');
    expect(await screen.findByRole('dialog', { name: avisoTutor.titulo })).toBeInTheDocument();
  });
});

describe('Lista de pendientes', () => {
  it('indica el avance de cada requisito', () => {
    render(
      <ListaPendientes
        pendientes={[
          {
            id: 'horarios',
            titulo: 'Horario de atención y DNI de los tutores',
            detalle: 'Faltan 2 tutores.',
            responsable: 'tutores',
            completo: false,
            avance: 3,
            total: 5,
          },
        ]}
      />,
    );
    expect(screen.getByText('3 de 5')).toBeInTheDocument();
  });
});

describe('Documento del plan', () => {
  const plan: PlanAccion = {
    escuelaId: 'E-PRB',
    unidad: 'Escuela Profesional de Prueba',
    facultad: 'Facultad de Prueba',
    anio: 2027,
    version: 1,
    actualizado: null,
    secciones: [
      { clave: 'presentacion', titulo: 'PRESENTACIÓN', texto: 'Párrafo ficticio.', editada: false },
      {
        clave: 'objetivo',
        titulo: 'OBJETIVO',
        texto: '## OBJETIVO GENERAL\nTexto.\n- Viñeta\n  - Anidada',
        editada: false,
      },
      {
        clave: 'actividades',
        titulo: 'DESCRIPCIÓN DE ACTIVIDADES',
        texto: 'Intro.',
        editada: false,
      },
      {
        clave: 'actividadesEspecificas',
        titulo: 'ACTIVIDADES ESPECÍFICAS',
        texto: '- Difusión',
        editada: false,
      },
      { clave: 'horario', titulo: 'HORARIO DE DOCENTES TUTORES', texto: 'Intro.', editada: false },
      { clave: 'tutorados', titulo: 'ASIGNACIÓN DE TUTORADOS', texto: 'Intro.', editada: false },
    ],
    actividades: [
      {
        semestre: 'I',
        actividad: 'Tutorías grupales e individuales',
        responsable: 'Docentes tutores',
        detalle: '',
        meses: [4, 5],
        origen: 'institucional',
      },
    ],
    tutores: [],
    tutorados: [
      {
        titulo: 'Alumnos activos del año 2024',
        estudiantes: [{ codigo: '2024010401', nombre: 'QUISPE, VALERIA', tca: 84, tutor: null }],
      },
    ],
    ingresantes: 'Los alumnos ingresantes 2027 estarán a cargo de: docente por designar.',
    riesgo: 'Esta relación se incorporará cuando el área académica remita los datos.',
    riesgoEditado: false,
    pendientes: [],
    puedeEditar: true,
  };

  it('sigue APA 7: títulos sin numerar y tablas numeradas con título y nota', () => {
    render(<DocumentoPlan plan={plan} />);
    expect(screen.getByRole('heading', { level: 2, name: 'PRESENTACIÓN' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'OBJETIVO GENERAL' })).toBeInTheDocument();
    expect(screen.getByText('Tabla 3')).toBeInTheDocument();
    expect(screen.getByText('Tabla 4')).toBeInTheDocument();
    expect(screen.getByText('Alumnos activos del año 2024')).toBeInTheDocument();
    expect(screen.getAllByText('Nota.')).toHaveLength(4);
    expect(screen.getAllByLabelText(/Se ejecuta en/)).toHaveLength(2);
    expect(screen.getByText('Por asignar')).toBeInTheDocument();
    expect(screen.getByText('Anidada')).toBeInTheDocument();
  });
});
describe('Relación de riesgo y facultad en el documento', () => {
  const base = {
    escuelaId: 'E-IIS',
    unidad: 'Escuela Profesional de Prueba',
    facultad: '',
    anio: 2027,
    version: 1,
    actualizado: null,
    secciones: [],
    actividades: [],
    tutores: [],
    tutorados: [],
    ingresantes: '',
    riesgo: 'Esta relación se incorporará cuando el área académica remita los datos.',
    riesgoEditado: false,
    pendientes: [],
    puedeEditar: true,
  } satisfies PlanAccion;

  const tutorados = { clave: 'tutorados', titulo: 'Tutorados', texto: '', editada: false };

  it('muestra el texto base mientras la Comisión no escribe la relación', () => {
    render(<DocumentoPlan plan={{ ...base, secciones: [tutorados] }} />);
    expect(screen.getByText(/Esta relación se incorporará/)).toBeInTheDocument();
    expect(screen.getByText(/artículo 33 b/)).toBeInTheDocument();
  });

  it('pinta la facultad escrita por la Comisión y su relación con viñetas', () => {
    render(
      <DocumentoPlan
        plan={{
          ...base,
          facultad: 'Facultad de Prueba',
          riesgo: '- 2024010499 · Estudiante ficticio\n- 2024010498 · Otra estudiante ficticia',
          riesgoEditado: true,
          secciones: [{ clave: 'tutorados', titulo: 'Tutorados', texto: '', editada: false }],
        }}
      />,
    );
    expect(screen.getByText('Facultad de Prueba')).toBeInTheDocument();
    expect(screen.getByText('2024010499 · Estudiante ficticio')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').length).toBeGreaterThanOrEqual(2);
  });
});

describe('Cronograma de actividades del plan', () => {
  const plan: PlanAccion = {
    escuelaId: 'E-PRB',
    unidad: 'Escuela Profesional de Prueba',
    facultad: 'Facultad de Prueba',
    anio: 2027,
    version: 2,
    actualizado: null,
    secciones: [],
    actividades: [
      {
        semestre: 'I',
        actividad: 'Tutorías grupales e individuales',
        responsable: 'Docentes tutores',
        detalle: '',
        meses: [4, 5],
        origen: 'institucional',
        clave: 'i0',
      },
      {
        semestre: 'II',
        actividad: 'Feria ficticia de tutoría',
        responsable: 'Comisión Permanente de Tutoría',
        detalle: 'Meta ficticia',
        meses: [9, 10],
        origen: 'escuela',
        clave: 'act-PLAN-E-IIS-1',
      },
      {
        semestre: 'I',
        actividad: 'Taller ficticio de hábitos de estudio',
        responsable: 'Docente tutor: Ríos Valverde Carmen Julia',
        detalle: '',
        meses: [5],
        origen: 'tutor',
        clave: 'act-PLAN-E-IIS-2',
      },
    ],
    tutores: [],
    tutorados: [],
    ingresantes: '',
    riesgo: '',
    riesgoEditado: false,
    pendientes: [],
    puedeEditar: true,
  };

  function montar() {
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={cliente}>
        <MemoryRouter>
          <CronogramaActividades plan={plan} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  beforeEach(() => {
    api.llamadas = [];
  });

  it('lista las actividades institucionales y las propias de la escuela', () => {
    montar();
    expect(screen.getByText('Tutorías grupales e individuales')).toBeInTheDocument();
    expect(screen.getByText('Feria ficticia de tutoría')).toBeInTheDocument();
    expect(screen.getByText('Propia de la escuela')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Semestre 2027-I' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Semestre 2027-II' })).toBeInTheDocument();
  });

  it('muestra la actividad de un tutor en el plan, con sus meses fijos y sin editarla', () => {
    montar();
    const fila = screen
      .getByText('Taller ficticio de hábitos de estudio')
      .closest('tr') as HTMLElement;
    expect(within(fila).getByText('Del tutor con sus tutorados')).toBeInTheDocument();
    expect(within(fila).getByText('Docente tutor: Ríos Valverde Carmen Julia')).toBeInTheDocument();
    expect(within(fila).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(within(fila).getByLabelText('Se ejecuta en May')).toBeInTheDocument();
    expect(within(fila).queryByRole('button')).not.toBeInTheDocument();
    // El tutor coordinador ve cuántas de sus 5 lleva.
    expect(screen.getByText(/Programaste 0 de 5 actividades de la escuela/)).toBeInTheDocument();
  });

  it('el tutor coordinador programa desde el cronograma y elige al responsable', () => {
    montar();
    fireEvent.click(screen.getByRole('button', { name: /Agregar actividad al semestre II/ }));
    const dialogo = screen.getByRole('dialog', { name: 'Programar actividad' });
    expect(within(dialogo).getByText('Responsable')).toBeInTheDocument();
    expect(within(dialogo).getByRole('button', { name: 'Ago' })).toBeInTheDocument();
  });

  it('guarda solo las actividades que cambiaron', async () => {
    montar();
    const guardar = screen.getByRole('button', { name: /Guardar meses/ });
    expect(guardar).toBeDisabled();

    const fila = screen.getByText('Tutorías grupales e individuales').closest('tr');
    fireEvent.click(
      within(fila as HTMLElement).getByLabelText('Tutorías grupales e individuales: Jun'),
    );
    expect(guardar).toBeEnabled();
    fireEvent.click(guardar);

    await waitFor(() =>
      expect(api.llamadas.find((l) => l.method === 'PUT')).toMatchObject({
        path: '/api/plan-accion/meses?anio=2027',
        body: { version: 2, meses: { i0: [4, 5, 6] } },
      }),
    );
  });

  it('no deja guardar una actividad sin meses', () => {
    montar();
    const fila = screen.getByText('Feria ficticia de tutoría').closest('tr');
    fireEvent.click(within(fila as HTMLElement).getByLabelText('Feria ficticia de tutoría: Set'));
    fireEvent.click(within(fila as HTMLElement).getByLabelText('Feria ficticia de tutoría: Oct'));
    expect(
      screen.getByText('Cada actividad debe tener al menos un mes marcado.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Guardar meses/ })).toBeDisabled();
  });
});
