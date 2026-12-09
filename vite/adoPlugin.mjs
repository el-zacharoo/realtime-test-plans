// Dev session + ADO proxy. The PAT is sealed into an HttpOnly cookie and
// attached to /ado-api requests. The browser never reads the token back.
// Production uses netlify/functions/session.mjs and ado-proxy.mjs instead.
import { readFileSync } from "node:fs";
import {
    TTL_MS,
    adoPatIsValid,
    publicSession,
    sealSession,
    sessionFromCookieHeader,
    setCookieHeader,
} from "../netlify/functions/lib/session.mjs";

function readOrg() {
    try {
        const text = readFileSync(new URL("../.env", import.meta.url), "utf8");
        for (const line of text.split("\n")) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith("#")) continue;
            const eq = trimmed.indexOf("=");
            if (eq === -1) continue;
            const key = trimmed.slice(0, eq).trim();
            if (key === "VITE_ADO_ORG" || key === "ADO_ORG") {
                return trimmed.slice(eq + 1).trim();
            }
        }
    } catch {
        // .env is optional; aucklandtransport is the org this dashboard queries.
    }
    return process.env.ADO_ORG || process.env.VITE_ADO_ORG || "aucklandtransport";
}

function sendJson(res, body, status = 200, extra = {}) {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    for (const [name, value] of Object.entries(extra)) res.setHeader(name, value);
    res.end(JSON.stringify(body));
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        req.on("data", (chunk) => chunks.push(chunk));
        req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
        req.on("error", reject);
    });
}

export function adoPlugin() {
    const org = readOrg();
    return {
        name: "realtime-ado",
        config() {
            return {
                define: {
                    "import.meta.env.VITE_ADO_ORG": JSON.stringify(org),
                },
                server: {
                    proxy: {
                        "/ado-api": {
                            target: `https://${org}.visualstudio.com`,
                            changeOrigin: true,
                            secure: true,
                            rewrite: (path) => path.replace(/^\/ado-api/, ""),
                            followRedirects: false,
                            configure: (proxy) => {
                                proxy.on("proxyReq", (proxyReq, req) => {
                                    const session = sessionFromCookieHeader(req.headers.cookie);
                                    if (session?.pat) {
                                        const token = Buffer.from(`:${session.pat}`).toString("base64");
                                        proxyReq.setHeader("Authorization", `Basic ${token}`);
                                    }
                                    proxyReq.removeHeader("cookie");
                                });
                            },
                        },
                    },
                },
            };
        },
        configureServer(server) {
            server.middlewares.use((req, res, next) => {
                const url = req.url?.split("?")[0] ?? "";
                if (url === "/session" || url.startsWith("/session/")) {
                    handleSession(req, res, org).catch(next);
                    return;
                }
                if (url.startsWith("/ado-api") && !sessionFromCookieHeader(req.headers.cookie)?.pat) {
                    sendJson(res, { message: "Not connected" }, 401);
                    return;
                }
                next();
            });
        },
    };
}

async function handleSession(req, res, org) {
    const session = sessionFromCookieHeader(req.headers.cookie);
    const secure = false;
    if (req.method === "GET") {
        sendJson(res, publicSession(session));
        return;
    }
    if (req.method === "DELETE") {
        sendJson(res, { connected: false }, 200, {
            "Set-Cookie": setCookieHeader("", { secure, clear: true }),
        });
        return;
    }
    if (req.method !== "POST") {
        sendJson(res, { error: "Method not allowed." }, 405);
        return;
    }
    let body;
    try {
        body = JSON.parse(await readBody(req));
    } catch {
        sendJson(res, { error: "Invalid body." }, 400);
        return;
    }
    const pat = typeof body?.pat === "string" ? body.pat.trim() : "";
    if (!pat) {
        sendJson(res, { error: "Enter your personal access token." }, 400);
        return;
    }
    let valid = false;
    try {
        valid = await adoPatIsValid(org, pat);
    } catch {
        sendJson(res, { error: "Couldn't reach Azure DevOps to check that token." }, 502);
        return;
    }
    if (!valid) {
        sendJson(
            res,
            { error: "That token was rejected. Check it is scoped to this organisation and has not expired." },
            401,
        );
        return;
    }
    const savedAt = Date.now();
    sendJson(res, publicSession({ pat, savedAt, expiresAt: savedAt + TTL_MS }), 200, {
        "Set-Cookie": setCookieHeader(sealSession(pat, savedAt), { secure }),
    });
}
