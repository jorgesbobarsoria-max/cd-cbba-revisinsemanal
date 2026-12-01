// Accesos por sitio y sección confirmados por el administrador.
// La UI los usa para ocultar acciones; las políticas de la base de datos son la barrera real.
export const MODULOS = ["revision", "mantenimiento", "historial"] as const;
export type Modulo = (typeof MODULOS)[number];
export const ETIQUETA_MODULO: Record<Modulo, string> = {
  revision: "Revisión semanal",
  mantenimiento: "Mantenimiento",
  historial: "Historial",
};
/** El historial solo se consulta; no tiene edición. */
export const MODULO_EDITABLE: Record<Modulo, boolean> = { revision: true, mantenimiento: true, historial: false };

export type Acceso = { ciudad: string; modulo: Modulo; puede_ver: boolean; puede_editar: boolean };

const norm = (s: string) => s.trim().toLowerCase();

export function tieneAcceso(
  opts: { esAdmin: boolean; accesos: Acceso[] },
  modulo: Modulo,
  tipo: "ver" | "editar",
  ciudad?: string | null,
): boolean {
  if (opts.esAdmin) return true;
  return opts.accesos.some(
    (a) =>
      a.modulo === modulo &&
      (!ciudad || !ciudad.trim() || norm(a.ciudad) === norm(ciudad)) &&
      (tipo === "editar" ? a.puede_editar : a.puede_ver || a.puede_editar),
  );
}

/** Normaliza una matriz de accesos: editar implica ver, y el historial no se edita. */
export function normalizarAccesos(accesos: Acceso[]): Acceso[] {
  return accesos.map((a) => {
    const editar = MODULO_EDITABLE[a.modulo] && a.puede_editar;
    return { ...a, puede_editar: editar, puede_ver: a.puede_ver || editar };
  });
}
