import {
  Activity,
  Award,
  Bell,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  CalendarRange,
  ChartNoAxesCombined,
  ClipboardCheck,
  ClipboardList,
  Database,
  FileText,
  FolderOpen,
  GraduationCap,
  HeartPulse,
  History,
  Layers,
  LayoutDashboard,
  ListChecks,
  Mail,
  Plug,
  Presentation,
  Printer,
  ScrollText,
  Send,
  ShieldCheck,
  Settings2,
  SlidersHorizontal,
  UserCheck,
  UserRound,
  Users,
} from '../components/ui/icons';
import type { Icono } from '../components/ui/icons';
import type { Role } from '../types/auth';

export interface NavigationItem {
  path: string;
  label: string;
  icon: Icono;
  /** Clave del contador dinámico que se muestra a la derecha. */
  counter?: 'sesiones' | 'pendientes' | 'derivaciones' | 'avisos' | 'observados' | 'revisiones';
  /** Submódulos con rutas reales o filtros admitidos por la página de destino. */
  children?: NavigationItem[];
}

export interface NavigationGroup {
  title: string;
  items: NavigationItem[];
}

/**
 * Navegación por rol. Los módulos siguen el alcance funcional del plan de
 * trabajo (acceso, formularios 01–12, sesiones y seguimiento, repositorio,
 * reportes y trazabilidad) y las nueve solicitudes de datos.
 */
export const navigation: Record<Role, NavigationGroup[]> = {
  estudiante: [
    {
      title: 'Inicio',
      items: [{ path: 'dashboard', label: 'Inicio', icon: LayoutDashboard }],
    },
    {
      title: 'Mi tutoría',
      items: [
        {
          path: 'instrumentos',
          label: 'Mis formularios',
          icon: ClipboardList,
          counter: 'pendientes',
          children: [
            { path: 'instrumentos?estado=enviado', label: 'Enviados', icon: ClipboardList },
            {
              path: 'instrumentos?estado=pendiente',
              label: 'Pendientes',
              icon: FileText,
              counter: 'pendientes',
            },
            { path: 'instrumentos', label: 'Todos', icon: ClipboardList },
          ],
        },
        { path: 'sesiones', label: 'Sesiones', icon: CalendarDays, counter: 'sesiones' },
        { path: 'tutor', label: 'Mi tutor', icon: UserCheck },
      ],
    },
    {
      title: 'Información y apoyo',
      items: [
        { path: 'expediente', label: 'Mis estudios', icon: GraduationCap },
        {
          path: 'derivaciones',
          label: 'Solicitudes de apoyo',
          icon: Send,
          counter: 'derivaciones',
          children: [
            { path: 'derivaciones', label: 'Todas las solicitudes de apoyo', icon: Send },
            { path: 'derivaciones?estado=seguimiento', label: 'En seguimiento', icon: Activity },
          ],
        },
        { path: 'salud', label: 'Salud y bienestar', icon: HeartPulse },
        { path: 'documentos', label: 'Documentos', icon: FolderOpen },
      ],
    },
    {
      title: 'Cuenta',
      items: [
        { path: 'avisos', label: 'Avisos', icon: Bell, counter: 'avisos' },
        { path: 'perfil', label: 'Mi perfil', icon: UserRound },
        { path: 'preferencias', label: 'Ajustes de pantalla', icon: Settings2 },
      ],
    },
  ],
  tutor: [
    {
      title: 'Inicio',
      items: [{ path: 'dashboard', label: 'Inicio', icon: LayoutDashboard }],
    },
    {
      title: 'Mi tutoría',
      items: [
        {
          path: 'instrumentos?ambito=propios',
          label: 'Mis formularios',
          icon: ClipboardList,
          counter: 'pendientes',
        },
        {
          path: 'instrumentos?ambito=estudiantes',
          label: 'Respuestas de estudiantes',
          icon: FileText,
          counter: 'revisiones',
        },
      ],
    },
    {
      title: 'Mis estudiantes',
      items: [
        { path: 'tutorados', label: 'Estudiantes', icon: Users },
        {
          path: 'sesiones',
          label: 'Sesiones',
          icon: CalendarCheck,
          counter: 'sesiones',
        },
        { path: 'asistencias', label: 'Asistencias', icon: UserCheck },
        {
          path: 'derivaciones',
          label: 'Solicitudes de apoyo',
          icon: Send,
          counter: 'derivaciones',
          children: [
            { path: 'derivaciones', label: 'Todas las solicitudes de apoyo', icon: Send },
            { path: 'derivaciones?estado=seguimiento', label: 'En seguimiento', icon: Activity },
          ],
        },
      ],
    },
    {
      title: 'Mi trabajo',
      items: [
        { path: 'reportes', label: 'Reportes', icon: ChartNoAxesCombined },
        { path: 'plan-accion', label: 'Plan de acción tutorial', icon: ClipboardCheck },
      ],
    },
    {
      title: 'Cuenta',
      items: [
        { path: 'avisos', label: 'Avisos', icon: Mail, counter: 'avisos' },
        { path: 'perfil', label: 'Mi perfil', icon: UserRound },
        { path: 'preferencias', label: 'Ajustes de pantalla', icon: Settings2 },
      ],
    },
  ],
  coordinacion: [
    {
      title: 'Inicio',
      items: [{ path: 'dashboard', label: 'Inicio', icon: LayoutDashboard }],
    },
    {
      title: 'Coordinación de tutoría',
      items: [
        { path: 'asignaciones', label: 'Asignar tutores', icon: UserCheck },
        { path: 'tutores', label: 'Tutores', icon: Presentation },
        { path: 'tutorados', label: 'Estudiantes', icon: Users },
        { path: 'plan', label: 'Plan de tutoría', icon: BookOpen },
        { path: 'plan-accion', label: 'Plan de acción tutorial', icon: ClipboardCheck },
        {
          path: 'revisiones',
          label: 'Informes',
          icon: ListChecks,
          counter: 'observados',
        },
      ],
    },
    {
      title: 'Seguimiento',
      items: [
        { path: 'reportes', label: 'Reportes', icon: ChartNoAxesCombined },
        { path: 'exportar', label: 'Exportar formatos', icon: Printer },
        { path: 'sesiones', label: 'Sesiones', icon: CalendarCheck, counter: 'sesiones' },
        { path: 'avisos', label: 'Avisos', icon: Mail, counter: 'avisos' },
      ],
    },
    {
      title: 'Administración',
      items: [
        {
          path: 'instrumentos',
          label: 'Formularios',
          icon: Layers,
          children: [
            { path: 'instrumentos', label: 'Formularios y versiones', icon: Layers },
            { path: 'campos', label: 'Preguntas y reglas', icon: SlidersHorizontal },
          ],
        },
        { path: 'permisos', label: 'Accesos y permisos', icon: ShieldCheck },
        { path: 'integraciones', label: 'Datos de otras áreas', icon: Plug },
        { path: 'padron', label: 'Padrón importado', icon: Database },
        { path: 'semestres', label: 'Semestres y fechas', icon: CalendarRange },
        { path: 'respaldos', label: 'Respaldos y restauración', icon: Database },
        { path: 'auditoria', label: 'Historial de cambios', icon: ScrollText },
      ],
    },
    {
      title: 'Cuenta',
      items: [
        { path: 'perfil', label: 'Mi perfil', icon: UserRound },
        { path: 'preferencias', label: 'Ajustes de pantalla', icon: Settings2 },
      ],
    },
  ],
};

/** Iconos usados fuera de la navegación, agrupados para reutilización. */
export const iconos = {
  Activity,
  Award,
  BookOpen,
  Database,
  FileText,
  GraduationCap,
  History,
  Users,
};

/** Módulo extra del docente designado coordinador de escuela: monitoreo de solo lectura de su escuela. */
const navegacionCoordinadorEscuela: NavigationGroup[] = [
  {
    title: 'Mi escuela',
    items: [{ path: 'monitoreo', label: 'Monitoreo de escuela', icon: ChartNoAxesCombined }],
  },
];

/** El Plan de Acción Tutorial de la escuela y los respaldos de BD son solo para administración institucional. */
const sinSoloAdminInstitucional = (grupos: NavigationGroup[]): NavigationGroup[] =>
  grupos.map((grupo) => ({
    ...grupo,
    items: grupo.items.filter((item) => item.path !== 'plan-accion' && item.path !== 'respaldos'),
  }));

export function gruposNavegacion(
  usuario:
    { role: Role; coordinadorEscuela?: boolean; adminInstitucional?: boolean } | null | undefined,
): NavigationGroup[] {
  if (!usuario) return [];
  if (usuario.role === 'coordinacion' && !usuario.adminInstitucional)
    return sinSoloAdminInstitucional(navigation.coordinacion);
  return usuario.role === 'tutor' && usuario.coordinadorEscuela
    ? [...navigation.tutor, ...navegacionCoordinadorEscuela]
    : navigation[usuario.role];
}
