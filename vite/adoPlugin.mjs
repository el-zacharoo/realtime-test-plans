// Dev session + ADO proxy. The PAT is sealed into an HttpOnly cookie and
// attached to /ado-api requests. The browser never reads the token back.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

const COOKIE_NAME = "ado_session";
const TTL_MS = 48 * 60 * 60 * 1000;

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

function secret() {
    return process.env.SESSION_SECRET || "dev-only-ado-session-secret";
}

function key() {
    return createHash("sha256").update(secret()).digest();
}

function sealSession(pat, savedAt = Date.now()) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key(), iv);
    const enc = Buffer.concat([
        cipher.update(JSON.stringify({ pat, savedAt }), "utf8"),
        cipher.final(),
    ]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([iv, tag, enc]).toString("base64url");
}

function openSession(token) {
    try {
        const buf = Buffer.from(token, "base64url");
        if (buf.length < 29) return null;
        const iv = buf.subarray(0, 12);
        const tag = buf.subarray(12, 28);
        const enc = buf.subarray(28);
        const decipher = createDecipheriv("aes-256-gcm", key(), iv);
        decipher.setAuthTag(tag);
        const plain = Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
        const data = JSON.parse(plain);
        if (!data?.pat || !data.savedAt) return null;
        if (Date.now() - data.savedAt > TTL_MS) return null;
        return {
            pat: String(data.pat),
            savedAt: Number(data.savedAt),
            expiresAt: Number(data.savedAt) + TTL_MS,
        };
    } catch {
        return null;
    }
}

function parseCookies(header) {
    const out = {};
    if (!header) return out;
    for (const part of String(header).split(";")) {
        const i = part.indexOf("=");
        if (i === -1) continue;
        const name = part.slice(0, i).trim();
        const value = part.slice(i + 1).trim();
        try {
            out[name] = decodeURIComponent(value);
        } catch {
            out[name] = value;
        }
    }
    return out;
}

export function sessionFromCookieHeader(header) {
    const token = parseCookies(header)[COOKIE_NAME];
    if (!token) return null;
    return openSession(token);
}

function setCookieHeader(token, clear = false) {
    return [
        `${COOKIE_NAME}=${clear ? "" : token}`,
        "Path=/",
        "HttpOnly",
        "SameSite=Lax",
        clear ? "Max-Age=0" : `Max-Age=${Math.floor(TTL_MS / 1000)}`,
    ].join("; ");
}

function publicSession(session) {
    if (!session) return { connected: false };
    return {
        connected: true,
        savedAt: session.savedAt,
        expiresAt: session.expiresAt,
        remainingMs: session.expiresAt - Date.now(),
    };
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

async function patIsValid(org, pat) {
    const auth = "Basic " + Buffer.from(`:${pat}`).toString("base64");
    const res = await fetch(
        `https://${org}.visualstudio.com/_apis/projects?api-version=7.1&$top=1`,
        { headers: { Authorization: auth }, redirect: "manual" },
    );
    return res.status === 200;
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
    if (req.method === "GET") {
        sendJson(res, publicSession(session));
        return;
    }
    if (req.method === "DELETE") {
        sendJson(res, { connected: false }, 200, { "Set-Cookie": setCookieHeader("", true) });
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
        valid = await patIsValid(org, pat);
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
        "Set-Cookie": setCookieHeader(sealSession(pat, savedAt)),
    });
}
