import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DocumentoConstancia } from './DocumentoConstancia';
import type { ConstanciaInstantanea } from '../../types/constancias';

const baseDocumento: ConstanciaInstantanea = {
  institucion: 'UNIVERSIDAD NACIONAL AGRARIA DE LA SELVA',
  facultadNombre: 'Facultad de Recursos Naturales Renovables',
  facultadAbreviatura: 'FRNR',
  escuelaNombre: 'Ingeniería Ambiental',
  escuelaAbreviatura: 'EPIA',
  decenio: 'Decenio de la igualdad de oportunidades para mujeres y hombres',
  nombreAnio: 'Año de la esperanza y fortalecimiento de la democracia',
  resolucion: 'Resolución N.° 500-2022-CU-R-UNAS',
  ciudadEmision: 'Tingo María',
  cargoSuscribe:
    'DECANO DE LA FACULTAD DE RECURSOS NATURALES RENOVABLES DE LA UNIVERSIDAD NACIONAL AGRARIA DE LA SELVA',
  tratamientoDocente: 'el/la M.Sc.',
  docenteNombre: 'Docente Tutor Ficticio',
  docenteCodigo: 'DOC-0421',
  semestreId: '2026-I',
  numeroOficio: 'OFICIO N.° 000457-2026-UNAS/FRNR',
  actividadesAcreditadas: 'Actividades de tutoría individual y grupal',
  logoDerechoUrl: null,
  firmantes: [
    {
      orden: 1,
      nombre: 'Autoridad Uno Ficticia',
      cargo: 'Vicerrector Académico – UNAS',
      tipoFirma: 'digital',
    },
    { orden: 2, nombre: 'Autoridad Dos Ficticia', cargo: 'Decano', tipoFirma: 'sello' },
    {
      orden: 3,
      nombre: 'Autoridad Tres Ficticia',
      cargo: 'Presidente de la Comisión Permanente de Tutoría',
      tipoFirma: 'sello',
    },
  ],
  sesionesIndividuales: 4,
  sesionesGrupales: 2,
  estudiantesAtendidos: 16,
  informeAprobadoPor: 'Coordinación de Tutoría',
  informeFechaAprobacion: '2026-11-18',
};

describe('DocumentoConstancia', () => {
  it('renderiza anverso y reverso con QR, datos dinámicos y logo general por defecto', () => {
    render(
      <DocumentoConstancia
        numeroConstancia="001-2026-EPIA-FRNR-UNAS"
        codigoVerificacion="UNAS-TEST-9999-ABCD"
        fechaEmision="2026-11-20"
        documento={baseDocumento}
        baseUrlVerificacion="https://tutoria.unas.edu.pe"
      />,
    );

    expect(screen.getAllByText(/CONSTANCIA N\.° 001-2026-EPIA-FRNR-UNAS/i)).toHaveLength(2);
    expect(screen.getByText(/DOCENTE TUTOR FICTICIO/)).toBeInTheDocument();
    expect(screen.getByText(/Tingo María, 20 de noviembre de 2026/)).toBeInTheDocument();
    expect(
      screen.getByAltText(/Logo general de Tutoría y Capacitación Docente/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Código QR de verificación/i })).toBeInTheDocument();
    expect(
      screen.getByText('https://tutoria.unas.edu.pe/verificar-constancia/UNAS-TEST-9999-ABCD'),
    ).toBeInTheDocument();
  });

  it('usa el logo específico de escuela cuando se configura logoDerechoUrl', () => {
    render(
      <DocumentoConstancia
        numeroConstancia="002-2026-EPIA-FRNR-UNAS"
        codigoVerificacion="UNAS-TEST-8888-ABCD"
        fechaEmision="2026-11-20"
        documento={{ ...baseDocumento, logoDerechoUrl: '/assets/logo-epia.png' }}
      />,
    );

    const logo = screen.getByAltText(/Logo institucional de Ingeniería Ambiental/i);
    expect(logo).toHaveAttribute('src', '/assets/logo-epia.png');
  });

  it('muestra marca de agua ANULADA cuando el estado es anulada', () => {
    render(
      <DocumentoConstancia
        numeroConstancia="003-2026-EPIA-FRNR-UNAS"
        codigoVerificacion="UNAS-TEST-7777-ABCD"
        fechaEmision="2026-11-20"
        estado="anulada"
        documento={baseDocumento}
      />,
    );

    expect(screen.getByLabelText('Constancia anulada')).toBeInTheDocument();
  });
});
