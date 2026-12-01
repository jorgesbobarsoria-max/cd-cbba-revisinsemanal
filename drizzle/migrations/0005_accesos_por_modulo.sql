CREATE TABLE public.user_accesos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  ciudad text NOT NULL,
  modulo text NOT NULL CHECK (modulo IN ('revision','mantenimiento','historial')),
  puede_ver boolean NOT NULL DEFAULT false,
  puede_editar boolean NOT NULL DEFAULT false,
  confirmado_por uuid,
  confirmado_en timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, ciudad, modulo)
);
GRANT SELECT ON public.user_accesos TO authenticated;
GRANT ALL ON public.user_accesos TO service_role;
ALTER TABLE public.user_accesos ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own or admin read accesos" ON public.user_accesos FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

-- Backfill: conserva el comportamiento actual
INSERT INTO public.user_accesos (user_id, ciudad, modulo, puede_ver, puede_editar)
SELECT p.id, c.ciudad, m.modulo, true,
  (m.modulo <> 'historial' AND public.has_role(p.id, 'tecnico') AND EXISTS (
     SELECT 1 FROM public.user_sitios s WHERE s.user_id = p.id AND lower(btrim(s.ciudad)) = lower(c.ciudad)))
FROM public.profiles p
CROSS JOIN (VALUES ('Cochabamba'),('La Paz'),('ENDE Matriz')) AS c(ciudad)
CROSS JOIN (VALUES ('revision'),('mantenimiento'),('historial')) AS m(modulo)
WHERE NOT public.has_role(p.id, 'admin')
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.tiene_acceso(_ciudad text, _modulo text, _editar boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN NOT public.es_usuario_activo() THEN false
    WHEN public.has_role(auth.uid(), 'admin') THEN true
    ELSE EXISTS (
      SELECT 1 FROM public.user_accesos a
      WHERE a.user_id = auth.uid() AND a.modulo = _modulo
        AND (_ciudad IS NULL OR btrim(_ciudad) = '' OR lower(btrim(a.ciudad)) = lower(btrim(_ciudad)))
        AND (CASE WHEN _editar THEN a.puede_editar ELSE (a.puede_ver OR a.puede_editar) END)
    )
  END
$$;
GRANT EXECUTE ON FUNCTION public.tiene_acceso(text, text, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.can_write_inspeccion(_inspeccion_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.inspecciones i
    WHERE i.id = _inspeccion_id
      AND (public.has_role(auth.uid(), 'admin') OR i.user_id = auth.uid())
      AND public.tiene_acceso(i.ciudad, 'revision', true)
  )
$$;
CREATE OR REPLACE FUNCTION public.can_read_inspeccion(_inspeccion_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.inspecciones i WHERE i.id = _inspeccion_id
    AND (public.tiene_acceso(i.ciudad, 'revision', false) OR public.tiene_acceso(i.ciudad, 'historial', false)))
$$;

DROP POLICY "inspecciones select" ON public.inspecciones;
DROP POLICY "inspecciones insert" ON public.inspecciones;
DROP POLICY "inspecciones update" ON public.inspecciones;
DROP POLICY "inspecciones delete" ON public.inspecciones;
CREATE POLICY "inspecciones select" ON public.inspecciones FOR SELECT TO authenticated
  USING (public.tiene_acceso(ciudad, 'revision', false) OR public.tiene_acceso(ciudad, 'historial', false));
CREATE POLICY "inspecciones insert" ON public.inspecciones FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND public.tiene_acceso(ciudad, 'revision', true));
CREATE POLICY "inspecciones update" ON public.inspecciones FOR UPDATE TO authenticated
  USING ((public.has_role(auth.uid(), 'admin') OR auth.uid() = user_id) AND public.tiene_acceso(ciudad, 'revision', true))
  WITH CHECK ((public.has_role(auth.uid(), 'admin') OR auth.uid() = user_id) AND public.tiene_acceso(ciudad, 'revision', true));
CREATE POLICY "inspecciones delete" ON public.inspecciones FOR DELETE TO authenticated
  USING ((public.has_role(auth.uid(), 'admin') OR (auth.uid() = user_id AND estado <> 'finalizada')) AND public.tiene_acceso(ciudad, 'revision', true));

DROP POLICY "mantenimientos select" ON public.mantenimientos;
DROP POLICY "mantenimientos insert" ON public.mantenimientos;
DROP POLICY "mantenimientos update" ON public.mantenimientos;
DROP POLICY "mantenimientos delete" ON public.mantenimientos;
CREATE POLICY "mantenimientos select" ON public.mantenimientos FOR SELECT TO authenticated
  USING (public.tiene_acceso(ciudad, 'mantenimiento', false) OR public.tiene_acceso(ciudad, 'historial', false));
CREATE POLICY "mantenimientos insert" ON public.mantenimientos FOR INSERT TO authenticated
  WITH CHECK (created_by = auth.uid() AND public.tiene_acceso(ciudad, 'mantenimiento', true));
CREATE POLICY "mantenimientos update" ON public.mantenimientos FOR UPDATE TO authenticated
  USING ((public.has_role(auth.uid(), 'admin') OR created_by = auth.uid()) AND public.tiene_acceso(ciudad, 'mantenimiento', true))
  WITH CHECK ((public.has_role(auth.uid(), 'admin') OR created_by = auth.uid()) AND public.tiene_acceso(ciudad, 'mantenimiento', true));
CREATE POLICY "mantenimientos delete" ON public.mantenimientos FOR DELETE TO authenticated
  USING ((public.has_role(auth.uid(), 'admin') OR (created_by = auth.uid() AND estado <> 'finalizado')) AND public.tiene_acceso(ciudad, 'mantenimiento', true));