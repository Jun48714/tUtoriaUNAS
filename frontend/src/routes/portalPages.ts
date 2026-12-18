import { lazy } from 'react';
import type { ComponentType } from 'react';
import echartsUrl from '../assets/vendor/echarts.min.js?url';

/** La navegación y la precarga comparten una única descarga por módulo. */
function precargable<T extends ComponentType>(loader: () => Promise<{ default: T }>) {
  let pending: ReturnType<typeof loader> | undefined;
  const load = () => {
    pending ??= loader().catch((error: unknown) => {
      pending = undefined;
      throw error;
    });
    return pending;
  };
  return Object.assign(lazy(load), { preload: load });
}
export const ProfilePage = precargable(() =>
  import('../pages/comun/ProfilePage').then((m) => ({ default: m.ProfilePage })),
);
export const PreferencesPage = precargable(() =>
  import('../pages/comun/PreferencesPage').then((m) => ({ default: m.PreferencesPage })),
);
export const PlanAccionPage = precargable(() =>
  import('../pages/comun/PlanAccionPage').then((m) => ({ default: m.PlanAccionPage })),
);
export const AppLayout = precargable(() =>
  import('../components/layout/AppLayoutConConsultas').then((m) => ({
    default: m.AppLayoutConConsultas,
  })),
);

// Tutorado
export const StudentDashboard = precargable(() =>
  import('../pages/estudiante/StudentDashboard').then((m) => ({ default: m.StudentDashboard })),
);
export const StudentSessions = precargable(() =>
  import('../pages/estudiante/StudentSessions').then((m) => ({ default: m.StudentSessions })),
);
export const StudentTutor = precargable(() =>
  import('../pages/estudiante/StudentTutor').then((m) => ({ default: m.StudentTutor })),
);
export const StudentInstruments = precargable(() =>
  import('../pages/estudiante/StudentInstruments').then((m) => ({ default: m.StudentInstruments })),
);
export const StudentInstrumentFill = precargable(() =>
  import('../pages/estudiante/StudentInstrumentFill').then((m) => ({
    default: m.StudentInstrumentFill,
  })),
);
export const StudentRecord = precargable(() =>
  import('../pages/estudiante/StudentRecord').then((m) => ({ default: m.StudentRecord })),
);
export const StudentReferrals = precargable(() =>
  import('../pages/estudiante/StudentReferrals').then((m) => ({ default: m.StudentReferrals })),
);
export const StudentHealth = precargable(() =>
  import('../pages/estudiante/StudentHealth').then((m) => ({ default: m.StudentHealth })),
);
export const StudentDocuments = precargable(() =>
  import('../pages/estudiante/StudentDocuments').then((m) => ({ default: m.StudentDocuments })),
);
export const StudentNotices = precargable(() =>
  import('../pages/estudiante/StudentNotices').then((m) => ({ default: m.StudentNotices })),
);

// Docente tutor
export const TutorDashboard = precargable(() =>
  import('../pages/tutor/TutorDashboard').then((m) => ({ default: m.TutorDashboard })),
);
export const TutorTutees = precargable(() =>
  import('../pages/tutor/TutorTutees').then((m) => ({ default: m.TutorTutees })),
);
export const TuteeRecord = precargable(() =>
  import('../pages/tutor/TuteeRecord').then((m) => ({ default: m.TuteeRecord })),
);
export const TutorSessions = precargable(() =>
  import('../pages/tutor/TutorSessions').then((m) => ({ default: m.TutorSessions })),
);
export const TutorAttendance = precargable(() =>
  import('../pages/tutor/TutorAttendance').then((m) => ({ default: m.TutorAttendance })),
);
export const TutorReferrals = precargable(() =>
  import('../pages/tutor/TutorReferrals').then((m) => ({ default: m.TutorReferrals })),
);
export const TutorInstruments = precargable(() =>
  import('../pages/tutor/TutorInstruments').then((m) => ({ default: m.TutorInstruments })),
);
export const TutorReports = precargable(() =>
  import('../pages/tutor/TutorReports').then((m) => ({ default: m.TutorReports })),
);
export const TutorNotices = precargable(() =>
  import('../pages/tutor/TutorNotices').then((m) => ({ default: m.TutorNotices })),
);

// Monitoreo de escuela (docente designado coordinador de escuela)
export const MonitoreoAvance = precargable(() =>
  import('../pages/monitoreo/MonitoreoAvance').then((m) => ({ default: m.MonitoreoAvance })),
);
export const MonitoreoSesiones = precargable(() =>
  import('../pages/monitoreo/MonitoreoSesiones').then((m) => ({ default: m.MonitoreoSesiones })),
);
export const MonitoreoFormatos = precargable(() =>
  import('../pages/monitoreo/MonitoreoFormatos').then((m) => ({ default: m.MonitoreoFormatos })),
);
export const MonitoreoDerivaciones = precargable(() =>
  import('../pages/monitoreo/MonitoreoDerivaciones').then((m) => ({
    default: m.MonitoreoDerivaciones,
  })),
);

// Coordinación de tutoría y gestión institucional
export const CoordDashboard = precargable(() =>
  import('../pages/coordinacion/CoordDashboard').then((m) => ({ default: m.CoordDashboard })),
);
export const CoordAssignments = precargable(() =>
  import('../pages/coordinacion/CoordAssignments').then((m) => ({ default: m.CoordAssignments })),
);
export const CoordTutors = precargable(() =>
  import('../pages/coordinacion/CoordTutors').then((m) => ({ default: m.CoordTutors })),
);
export const CoordTutees = precargable(() =>
  import('../pages/coordinacion/CoordTutees').then((m) => ({ default: m.CoordTutees })),
);
export const CoordPlan = precargable(() =>
  import('../pages/coordinacion/CoordPlan').then((m) => ({ default: m.CoordPlan })),
);
export const CoordReviews = precargable(() =>
  import('../pages/coordinacion/CoordReviews').then((m) => ({ default: m.CoordReviews })),
);
export const CoordReports = precargable(() =>
  import('../pages/coordinacion/CoordReports').then((m) => ({ default: m.CoordReports })),
);
export const CoordSessions = precargable(() =>
  import('../pages/coordinacion/CoordSessions').then((m) => ({ default: m.CoordSessions })),
);
export const CoordNotices = precargable(() =>
  import('../pages/coordinacion/CoordNotices').then((m) => ({ default: m.CoordNotices })),
);
export const CoordExports = precargable(() =>
  import('../pages/coordinacion/CoordExports').then((m) => ({ default: m.CoordExports })),
);
export const CoordFormats = precargable(() =>
  import('../pages/coordinacion/CoordFormats').then((m) => ({ default: m.CoordFormats })),
);
export const CoordFields = precargable(() =>
  import('../pages/coordinacion/CoordFields').then((m) => ({ default: m.CoordFields })),
);
export const CoordPermissions = precargable(() =>
  import('../pages/coordinacion/CoordPermissions').then((m) => ({ default: m.CoordPermissions })),
);
export const CoordIntegrations = precargable(() =>
  import('../pages/coordinacion/CoordIntegrations').then((m) => ({ default: m.CoordIntegrations })),
);
export const CoordSemesters = precargable(() =>
  import('../pages/coordinacion/CoordSemesters').then((m) => ({ default: m.CoordSemesters })),
);
export const CoordAudit = precargable(() =>
  import('../pages/coordinacion/CoordAudit').then((m) => ({ default: m.CoordAudit })),
);
export const CoordBackups = precargable(() =>
  import('../pages/coordinacion/CoordBackups').then((m) => ({ default: m.CoordBackups })),
);
export const CoordPadron = precargable(() =>
  import('../pages/coordinacion/CoordPadron').then((m) => ({ default: m.CoordPadron })),
);

const shared = {
  perfil: ProfilePage,
  preferencias: PreferencesPage,
};
const monitoreoSubvistas: Record<string, { preload(): Promise<unknown> }> = {
  sesiones: MonitoreoSesiones,
  formatos: MonitoreoFormatos,
  derivaciones: MonitoreoDerivaciones,
};
const pages: Record<string, Record<string, { preload(): Promise<unknown> }>> = {
  estudiante: {
    ...shared,
    dashboard: StudentDashboard,
    sesiones: StudentSessions,
    calendario: StudentSessions,
    tutor: StudentTutor,
    instrumentos: StudentInstruments,
    expediente: StudentRecord,
    derivaciones: StudentReferrals,
    salud: StudentHealth,
    documentos: StudentDocuments,
    avisos: StudentNotices,
  },
  tutor: {
    ...shared,
    dashboard: TutorDashboard,
    tutorados: TutorTutees,
    sesiones: TutorSessions,
    asistencias: TutorAttendance,
    calendario: TutorSessions,
    derivaciones: TutorReferrals,
    instrumentos: TutorInstruments,
    horario: TutorSessions,
    reportes: TutorReports,
    avisos: TutorNotices,
    monitoreo: MonitoreoAvance,
    'plan-accion': PlanAccionPage,
  },
  coordinacion: {
    ...shared,
    dashboard: CoordDashboard,
    asignaciones: CoordAssignments,
    tutores: CoordTutors,
    tutorados: CoordTutees,
    padron: CoordPadron,
    plan: CoordPlan,
    'plan-accion': PlanAccionPage,
    revisiones: CoordReviews,
    reportes: CoordReports,
    exportar: CoordExports,
    sesiones: CoordSessions,
    calendario: CoordSessions,
    horarios: CoordSessions,
    avisos: CoordNotices,
    instrumentos: CoordFormats,
    campos: CoordFields,
    permisos: CoordPermissions,
    integraciones: CoordIntegrations,
    semestres: CoordSemesters,
    respaldos: CoordBackups,
    auditoria: CoordAudit,
  },
};

/** Solo descarga la pantalla señalada; conserva la carga diferida del resto. */
export function preloadPortalRoute(path: string) {
  const [, role = '', module = 'dashboard', detail] = path.split('?')[0]!.split('/');
  const page =
    role === 'tutor' && module === 'tutorados' && detail
      ? TuteeRecord
      : role === 'tutor' && module === 'monitoreo' && detail
        ? (monitoreoSubvistas[detail] ?? MonitoreoAvance)
        : pages[role]?.[module || 'dashboard'];
  // Una precarga fallida no interrumpe la página actual. El clic puede reintentar.
  void page?.preload().catch(() => undefined);
  if (role === 'estudiante' && module === 'instrumentos' && detail) {
    void StudentInstrumentFill.preload().catch(() => undefined);
  }
}

/** Los tres paneles son pequeños y comparten sus dependencias. Se descargan al enviar el acceso. */
export function preloadLoginDestination() {
  for (const page of [AppLayout, StudentDashboard, TutorDashboard, CoordDashboard]) {
    void page.preload().catch(() => undefined);
  }
  // Los tres paneles abren con gráficas: así ECharts baja en paralelo y no tras montar el panel.
  if (!document.querySelector(`link[href="${echartsUrl}"]`)) {
    const enlace = document.createElement('link');
    enlace.rel = 'preload';
    enlace.as = 'script';
    enlace.href = echartsUrl;
    document.head.append(enlace);
  }
}
