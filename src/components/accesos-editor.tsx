import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CIUDADES } from "@/lib/sitios";
import { MODULOS, ETIQUETA_MODULO, MODULO_EDITABLE, normalizarAccesos, type Acceso, type Modulo } from "@/lib/accesos";
import { setUserAccesos } from "@/lib/admin.functions";
import { friendlyDbError } from "@/lib/friendly-errors";

type Props = {
  userId: string;
  nombre: string;
  accesos: Array<{ ciudad: string; modulo: string; puede_ver: boolean; puede_editar: boolean }>;
  onSaved: () => void;
};

function matriz(accesos: Props["accesos"]): Acceso[] {
  return CIUDADES.flatMap((ciudad) =>
    MODULOS.map((modulo) => {
      const a = accesos.find((x) => x.ciudad === ciudad && x.modulo === modulo);
      return { ciudad, modulo, puede_ver: a?.puede_ver ?? false, puede_editar: a?.puede_editar ?? false };
    }),
  );
}

export function AccesosEditor({ userId, nombre, accesos, onSaved }: Props) {
  const [filas, setFilas] = useState<Acceso[]>(() => matriz(accesos));
  const [busy, setBusy] = useState(false);
  const guardar = useServerFn(setUserAccesos);
  const original = JSON.stringify(matriz(accesos));
  useEffect(() => setFilas(JSON.parse(original) as Acceso[]), [original]);
  const cambiado = JSON.stringify(filas) !== original;

  const set = (ciudad: string, modulo: Modulo, campo: "puede_ver" | "puede_editar", valor: boolean) =>
    setFilas((fs) =>
      normalizarAccesos(
        fs.map((f) => {
          if (f.ciudad !== ciudad || f.modulo !== modulo) return f;
          const n = { ...f, [campo]: valor };
          if (campo === "puede_ver" && !valor) n.puede_editar = false;
          return n;
        }),
      ),
    );

  const confirmar = async () => {
    setBusy(true);
    try {
      await guardar({ data: { user_id: userId, accesos: filas } });
      toast.success(`Accesos confirmados para ${nombre}`);
      onSaved();
    } catch (e) {
      toast.error(friendlyDbError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      {CIUDADES.map((ciudad) => (
        <fieldset key={ciudad} className="rounded-lg border border-border/60 p-2">
          <legend className="px-1 text-[11px] font-semibold text-primary">{ciudad}</legend>
          <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-1 text-xs">
            <span />
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Ver</span>
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Editar</span>
            {MODULOS.map((modulo) => {
              const f = filas.find((x) => x.ciudad === ciudad && x.modulo === modulo)!;
              const etiqueta = `${ETIQUETA_MODULO[modulo]} en ${ciudad}`;
              return (
                <div key={modulo} className="contents">
                  <span className="min-w-0 truncate">{ETIQUETA_MODULO[modulo]}</span>
                  <Checkbox className="size-5 justify-self-center" aria-label={`Ver ${etiqueta}`} checked={f.puede_ver}
                    onCheckedChange={(v) => set(ciudad, modulo, "puede_ver", v === true)} />
                  {MODULO_EDITABLE[modulo] ? (
                    <Checkbox className="size-5 justify-self-center" aria-label={`Editar ${etiqueta}`} checked={f.puede_editar}
                      onCheckedChange={(v) => set(ciudad, modulo, "puede_editar", v === true)} />
                  ) : <span className="justify-self-center text-muted-foreground">—</span>}
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}
      <Button size="sm" className="w-full min-h-10" disabled={!cambiado || busy} onClick={confirmar}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
        {cambiado ? "Confirmar accesos" : "Accesos confirmados"}
      </Button>
    </div>
  );
}
