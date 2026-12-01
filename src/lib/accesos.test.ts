import { describe, it, expect } from "vitest";
import { tieneAcceso, normalizarAccesos, type Acceso } from "./accesos";

const accesos: Acceso[] = [
  { ciudad: "La Paz", modulo: "revision", puede_ver: true, puede_editar: true },
  { ciudad: "Cochabamba", modulo: "revision", puede_ver: true, puede_editar: false },
];

describe("accesos por sitio y sección", () => {
  it("edita solo en el sitio confirmado", () => {
    expect(tieneAcceso({ esAdmin: false, accesos }, "revision", "editar", "La Paz")).toBe(true);
    expect(tieneAcceso({ esAdmin: false, accesos }, "revision", "editar", "Cochabamba")).toBe(false);
  });
  it("sin acceso confirmado no ve la sección", () => {
    expect(tieneAcceso({ esAdmin: false, accesos }, "mantenimiento", "ver", "La Paz")).toBe(false);
    expect(tieneAcceso({ esAdmin: false, accesos }, "revision", "ver", "ENDE Matriz")).toBe(false);
  });
  it("el administrador tiene acceso total", () => {
    expect(tieneAcceso({ esAdmin: true, accesos: [] }, "historial", "ver", "La Paz")).toBe(true);
  });
  it("editar implica ver y el historial no se edita", () => {
    const [r, h] = normalizarAccesos([
      { ciudad: "La Paz", modulo: "revision", puede_ver: false, puede_editar: true },
      { ciudad: "La Paz", modulo: "historial", puede_ver: false, puede_editar: true },
    ]);
    expect(r?.puede_ver).toBe(true);
    expect(h?.puede_editar).toBe(false);
  });
});
