import { createClient } from "npm:@supabase/supabase-js@2";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

// Chave pública do projeto (projetos antigos usam a anon key; os novos, a publishable key).
function chavePublica(): string {
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  if (anon) return anon;
  try {
    const chaves = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
    return chaves.default ?? (Object.values(chaves)[0] as string);
  } catch {
    return Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
  }
}

// Cliente do Supabase com o login de quem chamou: as regras de acesso (RLS) valem normalmente.
export async function clienteDoUsuario(req: Request) {
  const sb = createClient(
    Deno.env.get("SUPABASE_URL")!,
    chavePublica(),
    { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } },
  );
  const { data } = await sb.auth.getUser();
  return data?.user ? sb : null;
}

// Chamada à API do Claude pedindo resposta em JSON.
export async function claudeJSON(modelo: string, sistema: string, usuario: string, maxTokens = 8000) {
  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": Deno.env.get("ANTHROPIC_API_KEY")!,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: modelo,
      max_tokens: maxTokens,
      system: sistema,
      messages: [{ role: "user", content: usuario }],
    }),
  });
  if (!resp.ok) throw new Error(`Claude ${resp.status}: ${await resp.text()}`);
  const dados = await resp.json();
  const texto = (dados.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
  const ini = texto.indexOf("{");
  const fim = texto.lastIndexOf("}");
  if (ini < 0 || fim < ini) throw new Error("Resposta da IA sem JSON");
  const tokens = (dados.usage?.input_tokens ?? 0) + (dados.usage?.output_tokens ?? 0);
  return { saida: JSON.parse(texto.slice(ini, fim + 1)), tokens };
}

export const horaBR = (d: string | null) =>
  d ? new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "";
