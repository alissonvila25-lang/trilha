// Material da Biblioteca no app da paciente (que não tem login).
//
// POST {token, doc} -> {url, mime, title}: confere na função patient_material do banco se aquele material está liberado
// para o código do link (e é da mesma psicóloga) e devolve um link do Storage que vale 10 minutos. Sem liberação: 404.
//
// Publicar com verify_jwt desligado: o app da paciente manda só a chave pública (que pode não ser um JWT). Quem decide
// é o código do link, conferido no banco. A chave de serviço fica só aqui dentro, nunca vai para o navegador.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
  JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default;
const VALIDADE = 600; // segundos

const ORIGENS = [
  "https://trilha-vert.vercel.app",
  "https://organizer-clinica.vercel.app",
  ...(Deno.env.get("IA_ORIGENS") || "").split(",").map((s) => s.trim()).filter(Boolean),
];
function cors(origin: string | null): Record<string, string> {
  const ok = origin && (ORIGENS.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
  return ok
    ? {
      "Access-Control-Allow-Origin": origin!,
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
    }
    : { "Vary": "Origin" };
}
const json = (body: unknown, status: number, h: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { ...h, "content-type": "application/json", "cache-control": "no-store" } });
// a chave antiga (service_role) é um JWT e vai também no Authorization; a nova (sb_secret_...) só no apikey
const auth = (): Record<string, string> => ({
  apikey: SERVICE,
  ...(SERVICE.startsWith("eyJ") ? { Authorization: "Bearer " + SERVICE } : {}),
  "content-type": "application/json",
});

Deno.serve(async (req) => {
  const h = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  if (req.method !== "POST") return json({ erro: "método" }, 405, h);
  if (!SERVICE) return json({ erro: "configuração" }, 500, h);
  let token = "", doc = "";
  try {
    const b = await req.json();
    token = String(b.token || "").trim().toUpperCase();
    doc = String(b.doc || "").trim().toLowerCase();
  } catch (_) { /* corpo inválido */ }
  if (!/^[A-Z0-9]{8,40}$/.test(token) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(doc)) {
    return json({ erro: "pedido inválido" }, 400, h);
  }
  const r = await fetch(SUPABASE_URL + "/rest/v1/rpc/patient_material", {
    method: "POST", headers: auth(), body: JSON.stringify({ p_token: token, p_doc: doc }),
  });
  if (!r.ok) return json({ erro: "banco" }, 502, h);
  const m = await r.json();
  if (!m || !m.path) return json({ erro: "não liberado" }, 404, h);
  const caminho = String(m.path).split("/").map(encodeURIComponent).join("/");
  const s = await fetch(SUPABASE_URL + "/storage/v1/object/sign/biblioteca/" + caminho, {
    method: "POST", headers: auth(), body: JSON.stringify({ expiresIn: VALIDADE }),
  });
  if (!s.ok) return json({ erro: "arquivo" }, 502, h);
  const assinado = (await s.json()).signedURL;
  if (!assinado) return json({ erro: "arquivo" }, 502, h);
  return json({ url: SUPABASE_URL + "/storage/v1" + assinado, mime: m.mime, title: m.title }, 200, h);
});
