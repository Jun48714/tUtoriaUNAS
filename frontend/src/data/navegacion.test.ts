import { describe, expect, it } from 'vitest';
import { gruposNavegacion } from './navegacion';

const rutas = (grupos: ReturnType<typeof gruposNavegacion>) =>
  grupos.flatMap((grupo) => grupo.items.map((item) => item.path));

describe('Plan de acción tutorial en el menú', () => {
  it('lo ven los tutores y la administración institucional', () => {
    expect(rutas(gruposNavegacion({ role: 'tutor' }))).toContain('plan-accion');
    expect(rutas(gruposNavegacion({ role: 'coordinacion', adminInstitucional: true }))).toContain(
      'plan-accion',
    );
  });

  it('no lo ve la coordinación de escuela sin administración institucional', () => {
    const items = rutas(gruposNavegacion({ role: 'coordinacion' }));
    expect(items).not.toContain('plan-accion');
    expect(items).toContain('plan');
  });

  it('solo la administración institucional ve respaldos y Plan de acción en coordinación', () => {
    const admin = rutas(gruposNavegacion({ role: 'coordinacion', adminInstitucional: true }));
    expect(admin).toContain('respaldos');
    expect(rutas(gruposNavegacion({ role: 'coordinacion' }))).toEqual(
      admin.filter((ruta) => ruta !== 'plan-accion' && ruta !== 'respaldos'),
    );
  });

  it('constancias figura para tutores y coordinación, pero no para estudiantes', () => {
    expect(rutas(gruposNavegacion({ role: 'tutor' }))).toContain('constancias');
    expect(rutas(gruposNavegacion({ role: 'coordinacion' }))).toContain('constancias');
    expect(rutas(gruposNavegacion({ role: 'coordinacion', adminInstitucional: true }))).toContain(
      'constancias',
    );
    expect(rutas(gruposNavegacion({ role: 'estudiante' }))).not.toContain('constancias');
  });
});
