import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { Home, History, Server, LogOut, Wrench, Shield, Sparkles } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useProfile } from "@/hooks/use-profile";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

const baseItems = [
  { to: "/", icon: Home, label: "Inicio", accessibleLabel: "Inicio" },
  { to: "/equipos", icon: Server, label: "Equipos", accessibleLabel: "Equipos" },
  { to: "/mantenimiento", icon: Wrench, label: "Mantenim.", accessibleLabel: "Mantenimiento" },
  { to: "/diagnostico", icon: Sparkles, label: "IA", accessibleLabel: "Diagnóstico de fallas con inteligencia artificial" },
  { to: "/historial", icon: History, label: "Historial", accessibleLabel: "Historial de revisiones" },
];

export function AppShell({ children, title }: { children: React.ReactNode; title?: string }) {
  const loc = useLocation();
  const nav = useNavigate();
  const { isAdmin, mustChangePassword, loading, user, etiquetaRol, permisos, puede } = useProfile();

  // Forzar cambio de contraseña en el primer inicio de sesión
  useEffect(() => {
    if (loading || !user) return;
    if (mustChangePassword && loc.pathname !== "/cambiar-password") {
      nav({ to: "/cambiar-password" });
    }
  }, [mustChangePassword, loading, user, loc.pathname, nav]);

  const items = [
    ...baseItems.filter((it) => {
      if (it.to === "/diagnostico") return isAdmin;
      if (loading) return true;
      if (it.to === "/mantenimiento") return puede("mantenimiento", "ver");
      if (it.to === "/historial") return puede("historial", "ver");
      return true;
    }),
    ...(isAdmin ? [{ to: "/admin", icon: Shield, label: "Admin", accessibleLabel: "Administración de usuarios" }] : []),
  ];

  return (
    <div className="app-shell min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 glass px-4 py-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <div className="size-9 shrink-0 rounded-xl bg-primary/15 border border-primary/40 grid place-items-center">
            <Server className="size-4 text-primary" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Data Center · CBBA</p>
            <h1 className="truncate text-sm font-semibold leading-tight">{title ?? "Revisión Semanal"}</h1>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {user && !loading && (
            <span
              title={`Sesión con permisos de ${etiquetaRol}`}
              className={cn(
                "text-[10px] uppercase tracking-wider px-2 py-1 rounded-full border font-semibold",
                permisos.esAdmin
                  ? "bg-primary/15 text-primary border-primary/40"
                  : permisos.esTecnico
                    ? "bg-warn/15 text-warn border-warn/40"
                    : "bg-muted/40 text-muted-foreground border-border",
              )}
            >
              {etiquetaRol}
            </span>
          )}
        <Button
          variant="secondary"
          size="icon"
          onClick={() => supabase.auth.signOut()}
          className="size-9 rounded-xl bg-secondary hover:bg-muted grid place-items-center"
          aria-label="Salir"
        >
          <LogOut className="size-4" />
        </Button>
        </div>
      </header>

      <main className="flex-1 px-4 py-5">{children}</main>

      <nav aria-label="Navegación principal" className="bottom-navigation fixed bottom-0 inset-x-0 z-30 bg-background border-t border-border">
        <div className="bottom-navigation-grid mx-auto grid grid-flow-col auto-cols-fr">
          {items.map((it) => {
            const active = loc.pathname === it.to || (it.to !== "/" && loc.pathname.startsWith(it.to));
            return (
              <Button asChild variant="ghost" key={it.to} className={cn(
                "bottom-navigation-item min-w-0 rounded-none border-t-[3px] px-0.5 py-2 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                active ? "border-primary text-primary bg-primary/10 hover:bg-primary/15 hover:text-primary font-bold" : "border-transparent text-muted-foreground hover:text-foreground",
              )}>
              <Link
                key={it.to}
                to={it.to}
                aria-current={active ? "page" : undefined}
                aria-label={it.accessibleLabel}
                title={it.accessibleLabel}
                className="flex items-center justify-center gap-1 transition-colors"
              >
                <it.icon aria-hidden="true" className="size-5 shrink-0" />
                <span className="bottom-navigation-short max-w-full truncate">{it.label}</span>
                {it.to === "/mantenimiento" && <span className="bottom-navigation-full max-w-full truncate">Mantenimiento</span>}
              </Link>
              </Button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
