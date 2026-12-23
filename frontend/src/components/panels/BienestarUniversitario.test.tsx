import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import * as api from '../../services/apiBienestar';
import { ApiError } from '../../services/apiClient';
import { BienestarUniversitario } from './BienestarUniversitario';

const conexion: api.ConexionBienestar = {
  activa: false,
  url: '',
  encabezado: 'Authorization',
  tieneClave: false,
  campos: [
    {
      id: 'nombre',
      grupo: 'Estudiante',
      etiqueta: 'Nombre completo',
      rutaPorDefecto: 'estudiante.nombre',
      ruta: 'estudiante.nombre',
    },
  ],
  prueba: '{}',
  actualizado: null,
  version: 3,
};

const historial: api.HistorialBienestar = {
  origen: 'prueba',
  estudiante: {
    nombre: 'Estudiante De Prueba',
    dni: '00000001',
    codigo: '20990001',
    escuela: null,
    celular: null,
    direccion: null,
    historialAl: '2026-12-23',
  },
  comedor: [{ convocatoria: 'Convocatoria 2024-II', fecha: '2024-09-05', estado: 'Beneficiario' }],
  usosComedor: null,
  residencia: [],
  bolsaTrabajo: null,
  atenciones: [
    { area: 'medicina', etiqueta: 'Medicina', total: 2 },
    { area: 'enfermeria', etiqueta: 'Enfermería', total: 0 },
  ],
};

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
});
afterEach(() => vi.restoreAllMocks());

const abrir = () => {
  vi.spyOn(api, 'obtenerConexionBienestar').mockResolvedValue(conexion);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <BienestarUniversitario />
    </QueryClientProvider>,
  );
};

it('muestra el historial recibido y distingue lo que la API no envió', async () => {
  const consultar = vi.spyOn(api, 'consultarHistorialBienestar').mockResolvedValue(historial);
  abrir();
  expect(await screen.findByText('API sin activar')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('DNI (8 dígitos)'), { target: { value: '00000001' } });
  fireEvent.click(screen.getByRole('button', { name: 'Consultar' }));

  expect(await screen.findByText('Estudiante De Prueba')).toBeTruthy();
  expect(consultar.mock.calls[0]?.[0]).toEqual({ tipo: 'dni', valor: '00000001' });
  expect(screen.getByText('Convocatoria 2024-II')).toBeTruthy();
  expect(screen.getByText('No postuló')).toBeTruthy();
  expect(screen.getByText('2 atenciones')).toBeTruthy();
  expect(screen.getByText('Uso del comedor: la API no envió este dato.')).toBeTruthy();
});

it('guarda la conexión con su versión y muestra el error del campo', async () => {
  const guardar = vi
    .spyOn(api, 'guardarConexionBienestar')
    .mockRejectedValueOnce(
      new ApiError('Revisa los datos.', 400, { url: ['Dirección no válida.'] }),
    )
    .mockResolvedValue({ ...conexion, activa: true, version: 4 });
  abrir();
  fireEvent.click(await screen.findByRole('button', { name: 'Conectar API' }));
  fireEvent.click(screen.getByRole('switch', { hidden: true }));
  fireEvent.change(screen.getByLabelText('Dirección de la API'), {
    target: { value: 'https://bienestar.unas.edu.pe/{valor}' },
  });
  const boton = screen.getByRole('button', { name: 'Guardar', hidden: true });
  fireEvent.submit(document.querySelector('dialog form')!);
  expect(await screen.findByText('Dirección no válida.')).toBeTruthy();
  await waitFor(() => expect(boton.hasAttribute('disabled')).toBe(false));
  fireEvent.submit(document.querySelector('dialog form')!);

  expect(await screen.findByText('API activa')).toBeTruthy();
  expect(guardar.mock.calls[1]?.[0]).toMatchObject({
    activa: true,
    version: 3,
    campos: { nombre: 'estudiante.nombre' },
  });
});
