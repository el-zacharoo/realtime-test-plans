// Session API. The browser POSTs a PAT once; this function validates it,
// seals it into an HttpOnly cookie, and returns only { connected }.
// GET reports whether a session exists. DELETE clears the cookie.

import {
    TTL_MS,
    adoPatIsValid,
    getSecret,
    publicSession,
    sealSession,
    sessionFromCookieHeader,
    setCookieHeader,
} from "./lib/session.mjs";

const ORG = process.env.ADO_ORG || "aucklandtransport";

const json = (body, status = 200, headers = {}) =>
    new Response(JSON.stringify(body), {
        status,
        headers: {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
            ...headers,
        },
    });

export default async (req) => {
    const url = new URL(req.url);
    const secure = url.protocol === "https:";
    const session = sessionFromCookieHeader(req.headers.get("cookie"));

    if (req.method === "GET") {
        return json(publicSession(session));
    }

    if (req.method === "DELETE") {
        return json(
            { connected: false },
            200,
            { "Set-Cookie": setCookieHeader("", { secure, clear: true }) },
        );
    }

    if (req.method === "POST") {
        if (!getSecret()) {
            return json({ error: "SESSION_SECRET is not configured." }, 500);
        }
        let body;
        try {
            body = await req.json();
        } catch {
            return json({ error: "Invalid body." }, 400);
        }
        const pat = typeof body.pat === "string" ? body.pat.trim() : "";
        if (!pat) {
            return json({ error: "Enter your Personal Access Token." }, 400);
        }
        if (!(await adoPatIsValid(ORG, pat))) {
            return json(
                {
                    error: "That token was rejected — check it's correct and hasn't expired.",
                },
                401,
            );
        }
        const savedAt = Date.now();
        const token = sealSession(pat, savedAt);
        return json(
            publicSession({
                pat,
                savedAt,
                expiresAt: savedAt + TTL_MS,
            }),
            200,
            { "Set-Cookie": setCookieHeader(token, { secure }) },
        );
    }

    return json({ error: "Method not allowed." }, 405);
};

export const config = {
    path: "/session",
};
