import { runCommand } from "@/lib/commands";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export async function POST(req: Request) {
  // Only this machine's own page may drive it (blocks other websites / LAN devices / DNS rebinding).
  const host = req.headers.get("host") ?? "";
  const origin = req.headers.get("origin");
  const site = req.headers.get("sec-fetch-site");
  if (!LOCAL_HOST.test(host) || (origin && !LOCAL_ORIGIN.test(origin)) || (site && site !== "same-origin")) {
    return Response.json({ handled: true, message: "Forbidden." }, { status: 403 });
  }

  let body: { text?: unknown; pending?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ handled: false, message: "" }, { status: 400 });
  }
  const text = typeof body.text === "string" ? body.text : "";
  const pending = body.pending === "shutdown" || body.pending === "restart" ? body.pending : undefined;
  if (!text || text.length > 300) return Response.json({ handled: false, message: "" });

  return Response.json(await runCommand(text, pending));
}

