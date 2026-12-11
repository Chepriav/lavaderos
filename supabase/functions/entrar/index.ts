// Entrar con NOMBRE + contraseña. Busca en el servidor el usuario cuyo nombre (user_metadata.nombre)
// coincide, inicia sesión con su correo y devuelve la sesión. Ningún correo sale hacia la página.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const norm = (s: string) =>
  String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim().replace(/\s+/g, " ");
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const { nombre, password } = await req.json();
    if (!nombre || !password) return json({ error: "Faltan el nombre o la contraseña" }, 400);
    const url = Deno.env.get("SUPABASE_URL")!;
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const n = norm(nombre);
    const emails: string[] = [];
    for (let page = 1; page <= 20; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
      if (error) throw error;
      for (const u of data.users) {
        const m = (u.user_metadata ?? {}) as Record<string, unknown>;
        const names = [m.nombre, m.name, m.display_name].filter(Boolean).map((x) => norm(String(x)));
        if (names.includes(n) && u.email) emails.push(u.email);
      }
      if (data.users.length < 200) break;
    }
    if (emails.length > 1) return json({ error: "Hay varias personas con ese nombre. Entra con tu correo." }, 409);
    if (emails.length === 0) return json({ error: "Usuario o contraseña incorrectos" }, 401);
    const anon = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });
    const { data, error } = await anon.auth.signInWithPassword({ email: emails[0], password });
    if (error || !data.session) return json({ error: "Usuario o contraseña incorrectos" }, 401);
    return json({ access_token: data.session.access_token, refresh_token: data.session.refresh_token });
  } catch (e) {
    return json({ error: "No se pudo entrar: " + String((e as Error)?.message ?? e) }, 500);
  }
});
