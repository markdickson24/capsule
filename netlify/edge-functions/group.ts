// /g/<code>: the page behind a group's poster QR code. Fully public, so everything it
// renders is attacker-supplied. Rendering lives in _shared/groupPage.ts.
import type { Config, Context } from "@netlify/edge-functions";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { GroupLookup, groupCodeFromPath, respond } from "./_shared/groupPage.ts";

async function lookUp(code: string): Promise<GroupLookup> {
  // Anon only: group_join_preview is not granted to service_role.
  const url = Netlify.env.get("SUPABASE_URL");
  const key = Netlify.env.get("SUPABASE_ANON_KEY");
  if (!url || !key) {
    console.error("[group] set SUPABASE_URL and SUPABASE_ANON_KEY in Netlify env vars with the Edge Functions scope");
    return { kind: "unavailable" };
  }
  try {
    const { data, error } = await createClient(url, key).rpc("group_join_preview", { p_code: code });
    if (error) {
      console.error(`[group] preview unavailable for ${code}: ${error.message}`);
      return { kind: "unavailable" };
    }
    return data?.[0] ? { kind: "ok", group: data[0] } : { kind: "missing" };
  } catch (e) {
    console.error(`[group] preview unavailable for ${code}: ${e}`);
    return { kind: "unavailable" };
  }
}

export default async (req: Request, _context: Context) => {
  const code = groupCodeFromPath(new URL(req.url).pathname);
  if (!code) return new Response("Not found", { status: 404 });
  // Turn on once the app build that opens capsule://group/ links is out.
  return respond(code, await lookUp(code), Netlify.env.get("GROUP_LINKS_LIVE") === "true");
};

export const config: Config = {
  path: "/g/*",
};
