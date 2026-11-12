// enviar-correos — envía por Microsoft Graph los correos pendientes de public.notificaciones_correo.
// Sigue la "Guía de envío de correos (Entra ID + Graph)" de TI, v0.4:
//   · client credentials, permiso Mail.Send de tipo Aplicación restringido por TI al buzón remitente (MAIL_SENDER);
//   · el secreto vive solo en variables de entorno de la función; no se escribe aquí ni en el repo (M4);
//   · destinatarios validados en el servidor contra MAIL_ALLOWED_DOMAINS (M6);
//   · MAIL_MODE=mock no llama a Graph (solo marca el correo como "simulado"); en producción debe estar vacío (M10);
//   · no se registra token, secreto, direcciones ni cuerpo; solo código de error y request-id (M8).
// La llama la base de datos (pg_net, al encolar y cada 5 min para reintentos) con la cabecera x-worker-key.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const MODO_MOCK = Deno.env.get("MAIL_MODE") === "mock";
const ES_PRODUCCION = Deno.env.get("APP_ENV") === "produccion";
const APP_URL = (Deno.env.get("APP_URL") ?? "").replace(/\/+$/, "");
const DOMINIOS = (Deno.env.get("MAIL_ALLOWED_DOMAINS") ?? "zubex.com.mx,zubex.com")
  .split(",").map((d) => d.trim().toLowerCase()).filter(Boolean);
const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const MAX_POR_CORRIDA = 10;

const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { "Content-Type": "application/json" } });

async function rpc<T>(nombre: string, args: Record<string, unknown>): Promise<T> {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${nombre}`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(`rpc ${nombre} falló: HTTP ${r.status}`);
  return (await r.json()) as T;
}

interface Pendiente {
  id: string; queja_id: string | null; destinatarios: string[]; asunto: string; cuerpo_texto: string; intentos: number;
}

const esperar = (ms: number) => new Promise((res) => setTimeout(res, ms));

function destinatariosValidos(para: string[]): boolean {
  if (!para.length || para.length > 20) return false;
  return para.every((d) => {
    const dominio = d.split("@")[1]?.toLowerCase();
    return EMAIL_RE.test(d) && !!dominio && DOMINIOS.includes(dominio);
  });
}

function configuracionGraph() {
  const c = {
    tenant: Deno.env.get("ENTRA_TENANT_ID"),
    cliente: Deno.env.get("ENTRA_MAIL_CLIENT_ID"),
    secreto: Deno.env.get("ENTRA_MAIL_CLIENT_SECRET"),
    remitente: Deno.env.get("MAIL_SENDER"),
  };
  return c.tenant && c.cliente && c.secreto && c.remitente
    ? { tenant: c.tenant, cliente: c.cliente, secreto: c.secreto, remitente: c.remitente }
    : null;
}

let tokenCache: { valor: string; expira: number } | null = null;
async function obtenerToken(cfg: NonNullable<ReturnType<typeof configuracionGraph>>): Promise<string> {
  if (tokenCache && tokenCache.expira > Date.now() + 60_000) return tokenCache.valor;
  const r = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(cfg.tenant)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: cfg.cliente, client_secret: cfg.secreto, grant_type: "client_credentials",
      scope: "https://graph.microsoft.com/.default",
    }),
  });
  const d = await r.json().catch(() => null) as { access_token?: string; expires_in?: number; error_description?: string } | null;
  if (!r.ok || !d?.access_token) {
    // El texto de Microsoft empieza con el código AADSTSxxxxx; se guarda solo ese código.
    const codigo = /AADSTS\d+/.exec(d?.error_description ?? "")?.[0] ?? `HTTP ${r.status}`;
    throw new Error(`token: ${codigo}`);
  }
  tokenCache = { valor: d.access_token, expira: Date.now() + (d.expires_in ?? 3000) * 1000 };
  return d.access_token;
}

async function enviarPorGraph(cfg: NonNullable<ReturnType<typeof configuracionGraph>>, c: Pendiente, texto: string) {
  const cuerpo = JSON.stringify({
    message: {
      subject: c.asunto,
      body: { contentType: "Text", content: texto },
      toRecipients: c.destinatarios.map((address) => ({ emailAddress: { address } })),
    },
    saveToSentItems: false,
  });
  for (let intento = 1; intento <= 3; intento++) {
    const token = await obtenerToken(cfg);
    const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(cfg.remitente)}/sendMail`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: cuerpo,
    });
    if (res.status === 202) return;
    if ([429, 503, 504].includes(res.status) && intento < 3) {
      await esperar(Math.min(Number(res.headers.get("retry-after")) || 2 ** intento, 10) * 1000);
      continue;
    }
    const err = await res.json().catch(() => null) as { error?: { code?: string } } | null;
    throw new Error(`Graph sendMail: HTTP ${res.status} ${err?.error?.code ?? ""} request-id=${res.headers.get("request-id") ?? "n/d"}`);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  if (!SUPABASE_URL || !SERVICE_KEY) return json({ error: "Función mal configurada" }, 500);

  // Solo la base de datos (con su llave interna) puede despertar a esta función.
  const clave = req.headers.get("x-worker-key");
  if (!clave || !(await rpc<boolean>("correo_worker_clave_valida", { p_clave: clave }).catch(() => false))) {
    return json({ error: "No autorizado" }, 401);
  }

  // M10: el modo simulado no se permite en producción.
  if (MODO_MOCK && ES_PRODUCCION) return json({ error: "MAIL_MODE=mock no está permitido en producción" }, 500);

  const cfg = MODO_MOCK ? null : configuracionGraph();
  if (!MODO_MOCK && !cfg) {
    // Sin credenciales todavía: los correos se quedan pendientes (no se cuentan intentos).
    return json({ estado: "sin_configurar" });
  }

  let pendientes: Pendiente[];
  try {
    pendientes = await rpc<Pendiente[]>("correo_tomar_pendientes", { p_limite: MAX_POR_CORRIDA });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }

  const resumen = { enviados: 0, simulados: 0, errores: 0 };
  for (const c of pendientes) {
    try {
      if (!destinatariosValidos(c.destinatarios)) {
        await rpc("correo_registrar_resultado", { p_id: c.id, p_estado: "error", p_error: "Destinatario no permitido" });
        resumen.errores++;
        continue;
      }
      const enlace = APP_URL && c.queja_id ? `${APP_URL}/detalle-queja.html?id=${c.queja_id}` : "la aplicación Quejas de Clientes";
      const texto = c.cuerpo_texto.replace("{{URL}}", enlace);

      if (MODO_MOCK) {
        console.log(`[MAIL MOCK] correo con ${c.destinatarios.length} destinatario(s); no se envió`);
        await rpc("correo_registrar_resultado", { p_id: c.id, p_estado: "simulado", p_proveedor: "mock" });
        resumen.simulados++;
      } else {
        await enviarPorGraph(cfg!, c, texto);
        await rpc("correo_registrar_resultado", { p_id: c.id, p_estado: "enviado", p_proveedor: "graph" });
        resumen.enviados++;
      }
    } catch (e) {
      // Solo metadatos: nunca token, secreto, direcciones ni cuerpo.
      const msg = (e as Error).message.slice(0, 250);
      console.error(`[correo ${c.id}] ${msg}`);
      await rpc("correo_registrar_resultado", { p_id: c.id, p_estado: "pendiente", p_error: msg }).catch(() => {});
      resumen.errores++;
    }
  }
  return json(resumen);
});
