import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { userDetailsSchema, exigirAdministrador } from "@/lib/user-details";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function ensureAdmin(context: { supabase: any; userId: string }) {
  const { data, error } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (error) throw new Error("No se pudo verificar permisos");
  exigirAdministrador(data);
}

export const listUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await ensureAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: profiles, error: pErr } = await supabaseAdmin
      .from("profiles")
      .select("id, email, full_name, cargo, atributos, must_change_password, is_active, created_at")
      .order("created_at", { ascending: false });
    if (pErr) throw new Error(pErr.message);

    const { data: rolesRows, error: rErr } = await supabaseAdmin
      .from("user_roles")
      .select("user_id, role");
    if (rErr) throw new Error(rErr.message);

    const { data: sitiosRows, error: sErr } = await supabaseAdmin
      .from("user_sitios")
      .select("user_id, ciudad");
    if (sErr) throw new Error(sErr.message);
    const sitiosByUser: Record<string, string[]> = {};
    (sitiosRows ?? []).forEach((r: { user_id: string; ciudad: string }) => {
      sitiosByUser[r.user_id] = [...(sitiosByUser[r.user_id] ?? []), r.ciudad];
    });

    const rolesByUser: Record<string, string[]> = {};
    (rolesRows ?? []).forEach((r) => {
      rolesByUser[r.user_id] = [...(rolesByUser[r.user_id] ?? []), r.role];
    });

    // Enriquecer con last_sign_in_at desde auth.admin
    const { data: authList, error: aErr } = await supabaseAdmin.auth.admin.listUsers({ perPage: 200 });
    if (aErr) throw new Error(aErr.message);
    const authByUser: Record<string, { last_sign_in_at: string | null; banned_until: string | null }> = {};
    authList.users.forEach((u) => {
      authByUser[u.id] = {
        last_sign_in_at: u.last_sign_in_at ?? null,
        banned_until: (u as unknown as { banned_until?: string | null }).banned_until ?? null,
      };
    });

    const { data: accesosRows, error: acErr } = await supabaseAdmin
      .from("user_accesos")
      .select("user_id, ciudad, modulo, puede_ver, puede_editar");
    if (acErr) throw new Error(acErr.message);
    const accesosByUser: Record<string, Array<{ ciudad: string; modulo: string; puede_ver: boolean; puede_editar: boolean }>> = {};
    (accesosRows ?? []).forEach((r) => {
      (accesosByUser[r.user_id] ??= []).push({ ciudad: r.ciudad, modulo: r.modulo, puede_ver: r.puede_ver, puede_editar: r.puede_editar });
    });

    return (profiles ?? []).map((p) => ({
      accesos: accesosByUser[p.id] ?? [],
      id: p.id,
      email: p.email,
      full_name: p.full_name,
      cargo: p.cargo,
      atributos: p.atributos,
      must_change_password: p.must_change_password,
      is_active: p.is_active,
      created_at: p.created_at,
      roles: rolesByUser[p.id] ?? [],
      sitios: sitiosByUser[p.id] ?? [],
      last_sign_in_at: authByUser[p.id]?.last_sign_in_at ?? null,
    }));
  });

export const createUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({
        email: z.string().trim().email().max(255),
        password: z.string().min(12).max(128),
        full_name: z.string().trim().max(120).optional(),
        cargo: z.string().trim().max(120).optional(),
        atributos: userDetailsSchema.shape.atributos.optional(),
        role: z.enum(["admin", "tecnico", "viewer"]),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await ensureAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
      user_metadata: {
        full_name: data.full_name ?? null,
        must_change_password: true,
      },

    });
    if (error) throw new Error(error.message);
    if (!created.user) throw new Error("No se pudo crear el usuario");

    // El trigger handle_new_user crea el profile y asigna el rol desde user_metadata.
    // Aseguramos consistencia:
    const { error: profileError } = await supabaseAdmin
      .from("profiles")
      .update({
        email: data.email,
        full_name: data.full_name ?? null,
        cargo: data.cargo || null,
        atributos: data.atributos ?? {},
        must_change_password: true,
        is_active: true,
      })
      .eq("id", created.user.id);
    if (profileError) throw new Error("Usuario creado, pero no se pudieron guardar sus datos. Edítalos desde Administración.");

    // Rehacer roles a exactamente el rol elegido
    await supabaseAdmin.from("user_roles").delete().eq("user_id", created.user.id);
    await supabaseAdmin.from("user_roles").insert({ user_id: created.user.id, role: data.role });

    return { id: created.user.id };
  });

export const updateUserDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input => userDetailsSchema.extend({ user_id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await ensureAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: old, error: readError } = await supabaseAdmin.from("profiles").select("email, full_name").eq("id", data.user_id).single();
    if (readError || !old) throw new Error("No se encontró el usuario");
    const changedEmail = old.email.toLowerCase() !== data.email.toLowerCase();
    const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(data.user_id, {
      ...(changedEmail ? { email: data.email } : {}),
      user_metadata: { full_name: data.full_name || null },
    });
    if (authError) throw new Error("No se pudieron actualizar los datos de acceso. Comprueba que el correo no pertenezca a otro usuario.");
    const { error } = await supabaseAdmin.from("profiles").update({
      email: data.email, full_name: data.full_name || null, cargo: data.cargo || null, atributos: data.atributos,
    }).eq("id", data.user_id);
    if (error) {
      const { error: restoreError } = await supabaseAdmin.auth.admin.updateUserById(data.user_id, {
        ...(changedEmail ? { email: old.email } : {}), user_metadata: { full_name: old.full_name },
      });
      if (restoreError) throw new Error("No se guardó el perfil, pero los datos de acceso cambiaron. Revisa el correo antes de volver a guardar.");
      throw new Error("No se guardaron los cambios del usuario. Inténtalo nuevamente.");
    }
    return { ok: true };
  });

export const updateUserRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({
        user_id: z.string().uuid(),
        role: z.enum(["admin", "tecnico", "viewer"]),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await ensureAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Prevenir que un admin se auto-degrade y deje al sistema sin admins
    if (data.user_id === context.userId && data.role !== "admin") {
      const { count } = await supabaseAdmin
        .from("user_roles")
        .select("*", { count: "exact", head: true })
        .eq("role", "admin");
      if ((count ?? 0) <= 1) {
        throw new Error("No puedes quitarte el rol admin: eres el único administrador");
      }
    }

    await supabaseAdmin.from("user_roles").delete().eq("user_id", data.user_id);
    const { error } = await supabaseAdmin
      .from("user_roles")
      .insert({ user_id: data.user_id, role: data.role });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const setUserSitios = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({
        user_id: z.string().uuid(),
        sitios: z.array(z.string().trim().min(1).max(80)).max(20),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await ensureAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const unicos = Array.from(new Set(data.sitios.map((s) => s.trim())));
    await supabaseAdmin.from("user_sitios").delete().eq("user_id", data.user_id);
    if (unicos.length > 0) {
      const { error } = await supabaseAdmin
        .from("user_sitios")
        .insert(unicos.map((ciudad) => ({ user_id: data.user_id, ciudad })));
      if (error) throw new Error(error.message);
    }
    return { ok: true };
  });

export const setUserActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z.object({ user_id: z.string().uuid(), is_active: z.boolean() }).parse(data),
  )
  .handler(async ({ data, context }) => {
    await ensureAdmin(context);
    if (data.user_id === context.userId && !data.is_active) {
      throw new Error("No puedes desactivarte a ti mismo");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Protección del último administrador activo
    if (!data.is_active) {
      const { data: esAdmin } = await supabaseAdmin
        .from("user_roles").select("user_id").eq("user_id", data.user_id).eq("role", "admin").maybeSingle();
      if (esAdmin) {
        const { data: admins } = await supabaseAdmin.from("user_roles").select("user_id").eq("role", "admin");
        const ids = (admins ?? []).map((a: { user_id: string }) => a.user_id);
        const { data: activos } = await supabaseAdmin
          .from("profiles").select("id").in("id", ids).eq("is_active", true);
        if ((activos ?? []).length <= 1) {
          throw new Error("No se puede desactivar al único administrador activo");
        }
      }
    }

    // Ban / unban via auth admin
    const { error: banErr } = await supabaseAdmin.auth.admin.updateUserById(data.user_id, {
      ban_duration: data.is_active ? "none" : "876000h", // ~100 años
    });
    if (banErr) throw new Error(banErr.message);

    await supabaseAdmin
      .from("profiles")
      .update({ is_active: data.is_active })
      .eq("id", data.user_id);

    return { ok: true };
  });

export const deleteUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => z.object({ user_id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    await ensureAdmin(context);
    if (data.user_id === context.userId) {
      throw new Error("No puedes eliminarte a ti mismo");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Protección del último administrador
    const { data: esAdmin } = await supabaseAdmin
      .from("user_roles").select("user_id").eq("user_id", data.user_id).eq("role", "admin").maybeSingle();
    if (esAdmin) {
      const { count } = await supabaseAdmin
        .from("user_roles").select("user_id", { count: "exact", head: true }).eq("role", "admin");
      if ((count ?? 0) <= 1) throw new Error("No se puede eliminar al único administrador");
    }

    const { error } = await supabaseAdmin.auth.admin.deleteUser(data.user_id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const resetUserPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({
        user_id: z.string().uuid(),
        new_password: z.string().min(12).max(128),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await ensureAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.auth.admin.updateUserById(data.user_id, {
      password: data.new_password,
    });
    if (error) throw new Error(error.message);
    await supabaseAdmin
      .from("profiles")
      .update({ must_change_password: true })
      .eq("id", data.user_id);
    return { ok: true };
  });

export const markPasswordChanged = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // Cualquier usuario autenticado marca SU propio flag como falso.
    const { error } = await context.supabase
      .from("profiles")
      .update({ must_change_password: false })
      .eq("id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const setUserAccesos = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    z
      .object({
        user_id: z.string().uuid(),
        accesos: z
          .array(
            z.object({
              ciudad: z.string().trim().min(1).max(80),
              modulo: z.enum(["revision", "mantenimiento", "historial"]),
              puede_ver: z.boolean(),
              puede_editar: z.boolean(),
            }),
          )
          .max(100),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await ensureAdmin(context);
    const { normalizarAccesos } = await import("@/lib/accesos");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const filas = normalizarAccesos(data.accesos).map((a) => ({
      ...a,
      user_id: data.user_id,
      confirmado_por: context.userId,
      confirmado_en: new Date().toISOString(),
    }));
    if (filas.length > 0) {
      const { error } = await supabaseAdmin.from("user_accesos").upsert(filas, { onConflict: "user_id,ciudad,modulo" });
      if (error) throw new Error("No se pudieron guardar los accesos");
    }
    return { ok: true };
  });
