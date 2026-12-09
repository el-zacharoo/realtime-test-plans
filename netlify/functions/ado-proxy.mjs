// Netlify Function that replaces the Vite dev-server proxy in production.
//
// The browser calls same-origin "/ado-api/...". The PAT lives in an HttpOnly
// session cookie (set by /session), not in JS. This function unseals that
// cookie into the "Authorization: Basic <base64 :pat>" header ADO expects and
// forwards the request — path, query, method and body — to Azure DevOps.
//
// Redirects are NOT followed: a bad/expired PAT makes ADO respond with a 302
// to the sign-in page (or 401/203), which the client treats as an auth
// failure and re-prompts. Following the redirect would return an HTML login
// page with a 200 and mask the failure.

import { sessionFromCookieHeader } from "./lib/session.mjs";

const ORG = process.env.ADO_ORG || "aucklandtransport";
const ADO_BASE = `https://${ORG}.visualstudio.com`;

export default async (req) => {
    const url = new URL(req.url);

    // Strip the "/ado-api" prefix to get the real ADO path; keep the query.
    const adoPath = url.pathname.replace(/^\/ado-api/, "");
    const target = `${ADO_BASE}${adoPath}${url.search}`;

    const headers = {};
    const session = sessionFromCookieHeader(req.headers.get("cookie"));
    const pat = session?.pat;
    if (!pat) {
        return new Response(JSON.stringify({ message: "Not connected" }), {
            status: 401,
            headers: {
                "Content-Type": "application/json",
                "Cache-Control": "no-store",
            },
        });
    }
    headers["Authorization"] =
        "Basic " + Buffer.from(`:${pat}`).toString("base64");
    const contentType = req.headers.get("content-type");
    if (contentType) headers["Content-Type"] = contentType;

    const init = {
        method: req.method,
        headers,
        redirect: "manual",
    };
    if (req.method !== "GET" && req.method !== "HEAD") {
        init.body = await req.text();
    }

    const adoRes = await fetch(target, init);
    const body = await adoRes.text();

    return new Response(body, {
        status: adoRes.status,
        headers: {
            "Content-Type":
                adoRes.headers.get("content-type") || "application/json",
            "Cache-Control": "no-store",
        },
    });
};

// Bind this function directly to the "/ado-api/*" route so the browser's
// existing same-origin requests reach it unchanged (no rewrite needed).
export const config = {
    path: "/ado-api/*",
};
