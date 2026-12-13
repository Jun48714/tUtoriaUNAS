import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ApiClient from '../../services/apiClient';
import type { AvisoPat, PlanAccion } from '../../types/planAccion';
import { AvisoPlanAccion } from './AvisoPlanAccion';
import { DocumentoPlan } from './DocumentoPlan';
import { EditorMeses } from './EditorMeses';
import { ListaPendientes } from './ListaPendientes';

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
    if (method === 'PUT') {
      api.avisos = [];
      return Promise.resolve({});
    }
    return Promise.resolve(null);
  },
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

describe('Editor de meses del plan', () => {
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
          <EditorMeses plan={plan} />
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
  });

  it('guarda solo las actividades que cambiaron', async () => {
    montar();
    const guardar = screen.getByRole('button', { name: /Guardar meses/ });
    expect(guardar).toBeDisabled();

    const fila = screen.getByText('Tutorías grupales e individuales').closest('.pat-meses__fila');
    fireEvent.click(within(fila as HTMLElement).getByLabelText('Jun'));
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
    const fila = screen.getByText('Feria ficticia de tutoría').closest('.pat-meses__fila');
    fireEvent.click(within(fila as HTMLElement).getByLabelText('Set'));
    fireEvent.click(within(fila as HTMLElement).getByLabelText('Oct'));
    expect(
      screen.getByText('Cada actividad debe tener al menos un mes marcado.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Guardar meses/ })).toBeDisabled();
  });
});
