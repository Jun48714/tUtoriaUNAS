import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ChecklistRequisitosConstancia } from './ChecklistRequisitosConstancia';
import type { ElegibleConstancia } from '../../types/constancias';

const seguimientoConPendientes: ElegibleConstancia = {
  tutorId: 'DOC-0421',
  docenteNombre: 'Luis Alberto Vela Ríos',
  docenteCodigo: 'DOC-0421',
  correo: 'lvela@unas.edu.pe',
  escuelaId: 'E-IIS',
  escuelaNombre: 'Ingeniería en Informática y Sistemas',
  facultadNombre: 'Facultad de Ingeniería en Informática y Sistemas',
  semestreId: '2026-II',
  estudiantesAsignados: 10,
  informeId: null,
  estadoInforme: 'sin-informe',
  informeEnviado: null,
  informeRevisadoPor: null,
  sesionesIndividuales: 3,
  sesionesGrupales: 1,
  estudiantesAtendidos: 8,
  estadoElegibilidad: 'sin-informe',
  actividadesSugeridas: 'Actividades de tutoría individual y grupal',
  constanciaVigenteId: null,
  numeroConstancia: null,
  requisitos: [
    {
      clave: 'asignaciones',
      titulo: 'Tutorados asignados en el semestre',
      cumplido: true,
      estado: 'cumplido',
      detalle: '10 estudiantes asignados en 2026-II.',
      accionRuta: null,
    },
    {
      clave: 'sesiones',
      titulo: 'Sesiones de tutoría con asistencia confirmada',
      cumplido: true,
      estado: 'cumplido',
      detalle: '4 sesiones confirmadas.',
      accionRuta: null,
    },
    {
      clave: 'informe-enviado',
      titulo: 'Presentación del Informe Semestral (F02)',
      cumplido: false,
      estado: 'pendiente',
      detalle: 'Falta completar y presentar el Informe Semestral de Tutoría (F02).',
      accionRuta: '/tutor/instrumentos?ambito=propios',
    },
    {
      clave: 'informe-aprobado',
      titulo: 'Aprobación del Informe F02 por Administración',
      cumplido: false,
      estado: 'pendiente',
      detalle: 'Se habilita una vez presentado el informe F02.',
      accionRuta: null,
    },
    {
      clave: 'emision',
      titulo: 'Emisión oficial de la constancia',
      cumplido: false,
      estado: 'pendiente',
      detalle: 'Se habilita tras la aprobación del informe F02.',
      accionRuta: null,
    },
  ],
  faltantes: ['Presentar informe semestral F02'],
};

describe('ChecklistRequisitosConstancia', () => {
  it('muestra al docente qué le falta y el enlace directo para completarlo', () => {
    render(
      <MemoryRouter>
        <ChecklistRequisitosConstancia
          seguimiento={seguimientoConPendientes}
          esVistaPropia
          mostrarAcciones
        />
      </MemoryRouter>,
    );

    expect(screen.getByText(/2 de 5/)).toBeInTheDocument();
    expect(screen.getByText(/Qué te falta para obtener tu constancia/i)).toBeInTheDocument();
    expect(screen.getByText('Presentar informe semestral F02')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Completar F02/i })).toHaveAttribute(
      'href',
      '/tutor/instrumentos?ambito=propios',
    );
  });

  it('en vista de solo lectura del coordinador tutor muestra faltantes sin enlaces de edición', () => {
    render(
      <MemoryRouter>
        <ChecklistRequisitosConstancia
          seguimiento={seguimientoConPendientes}
          esVistaPropia={false}
          mostrarAcciones={false}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText(/Pendiente para emitir esta constancia/i)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Completar F02/i })).not.toBeInTheDocument();
  });
});
