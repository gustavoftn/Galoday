// Inscrição dos aparelhos nos avisos.
// GET    -> { publicKey } para o navegador criar a inscrição
// POST   -> { endpoint, keys: { p256dh, auth } } grava a inscrição
// DELETE -> { endpoint } apaga a inscrição
import { cors, db, endpointValido, json, vapid } from "../_shared/push.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    if (req.method === "GET") {
      const { publica } = await vapid();
      return json({ publicKey: publica });
    }
    const body = await req.json().catch(() => ({}));
    if (!endpointValido(body?.endpoint)) return json({ error: "Inscrição inválida" }, 400);

    if (req.method === "POST") {
      const { p256dh, auth } = body.keys || {};
      if (typeof p256dh !== "string" || typeof auth !== "string" || p256dh.length > 200 || auth.length > 100) {
        return json({ error: "Inscrição inválida" }, 400);
      }
      const { error } = await db.from("push_inscricoes").upsert({ endpoint: body.endpoint, p256dh, auth });
      if (error) throw error;
      return json({ ok: true });
    }
    if (req.method === "DELETE") {
      await db.from("push_inscricoes").delete().eq("endpoint", body.endpoint);
      return json({ ok: true });
    }
    return json({ error: "Método não permitido" }, 405);
  } catch (e) {
    console.error(e);
    return json({ error: "Erro ao salvar a inscrição" }, 500);
  }
});
