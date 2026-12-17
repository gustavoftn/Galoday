// Código comum às funções de aviso: banco (service role) e chaves VAPID.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

export const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

export async function lerConfig(chave: string): Promise<string | null> {
  const { data } = await db.from("push_config").select("valor").eq("chave", chave).maybeSingle();
  return data?.valor ?? null;
}

// As chaves VAPID são geradas na primeira chamada e guardadas no banco,
// assim a chave privada nunca passa por outro lugar.
export async function vapid() {
  let publica = await lerConfig("vapid_publica");
  let privada = await lerConfig("vapid_privada");
  if (!publica || !privada) {
    const k = webpush.generateVAPIDKeys();
    // Se duas chamadas gerarem ao mesmo tempo, vale a primeira gravada
    await db.from("push_config").upsert(
      [{ chave: "vapid_publica", valor: k.publicKey }, { chave: "vapid_privada", valor: k.privateKey }],
      { onConflict: "chave", ignoreDuplicates: true },
    );
    publica = await lerConfig("vapid_publica");
    privada = await lerConfig("vapid_privada");
  }
  webpush.setVapidDetails("https://galoday.vercel.app", publica!, privada!);
  return { publica: publica!, webpush };
}

// Só aceita endereços dos serviços de push dos navegadores (Chrome, Firefox, Edge, Safari)
export function endpointValido(url: unknown): url is string {
  if (typeof url !== "string" || url.length > 1000) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && /(^|\.)(googleapis\.com|mozilla\.com|notify\.windows\.com|push\.apple\.com)$/.test(u.hostname);
  } catch {
    return false;
  }
}

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
};

export const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
