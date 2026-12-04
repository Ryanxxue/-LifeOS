import { randomBytes, createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { originOf, requireUser } from "@/lib/api";
import {
  authorizeUrl,
  corosBase,
  corosRedirectUri,
  registerClient,
} from "@/lib/coros/auth";

function b64url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await requireUser();
  const origin = originOf(req);
  const back = (q: string) => NextResponse.redirect(new URL(`/me?${q}`, origin));

  if (!user) return NextResponse.redirect(new URL("/login", origin));

  const base = corosBase();
  const redirectUri = corosRedirectUri(origin);

  try {
    const clientId = await registerClient(base, redirectUri);
    const verifier = b64url(randomBytes(48));
    const challenge = b64url(createHash("sha256").update(verifier).digest());
    const state = `coros_${b64url(randomBytes(12))}`;

    const res = NextResponse.redirect(
      authorizeUrl({ base, clientId, redirectUri, state, challenge }),
    );
    res.cookies.set(
      "coros_oauth",
      JSON.stringify({ verifier, state, client_id: clientId, redirect_uri: redirectUri }),
      {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 600,
      },
    );
    return res;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return back(`coros_error=${encodeURIComponent(msg)}`);
  }
}
