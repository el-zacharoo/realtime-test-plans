// Shared session helpers for the Netlify functions and the Vite dev stand-in.
// The PAT is sealed into an HttpOnly cookie. The browser only ever sees
// { connected, savedAt, expiresAt } — never the token.

import {
    createCipheriv,
    createDecipheriv,
    createHash,
    randomBytes,
} from "node:crypto";

export const COOKIE_NAME = "ado_session";
export const TTL_MS = 48 * 60 * 60 * 1000;

export function getSecret() {
    if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
    // Local Vite only. Production (Netlify) must set SESSION_SECRET.
    if (process.env.NETLIFY) return null;
    return "dev-only-ado-session-secret";
}

function key() {
    const secret = getSecret();
    if (!secret) {
        throw new Error("SESSION_SECRET is not set");
    }
    return createHash("sha256").update(secret).digest();
}

export function sealSession(pat, savedAt = Date.now()) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key(), iv);
    const plain = Buffer.from(
        JSON.stringify({ pat, savedAt }),
        "utf8",
    );
    const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([iv, tag, enc]).toString("base64url");
}

export function openSession(token) {
    try {
        const buf = Buffer.from(token, "base64url");
        if (buf.length < 29) return null;
        const iv = buf.subarray(0, 12);
        const tag = buf.subarray(12, 28);
        const enc = buf.subarray(28);
        const decipher = createDecipheriv("aes-256-gcm", key(), iv);
        decipher.setAuthTag(tag);
        const plain = Buffer.concat([
            decipher.update(enc),
            decipher.final(),
        ]).toString("utf8");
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

export function parseCookies(header) {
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

/** @param {{ secure?: boolean, clear?: boolean }} [opts] */
export function setCookieHeader(token, opts = {}) {
    const { secure = false, clear = false } = opts;
    const parts = [
        `${COOKIE_NAME}=${clear ? "" : token}`,
        "Path=/",
        "HttpOnly",
        "SameSite=Lax",
        clear ? "Max-Age=0" : `Max-Age=${Math.floor(TTL_MS / 1000)}`,
    ];
    if (secure) parts.push("Secure");
    return parts.join("; ");
}

export function publicSession(session) {
    if (!session) return { connected: false };
    return {
        connected: true,
        savedAt: session.savedAt,
        expiresAt: session.expiresAt,
        remainingMs: session.expiresAt - Date.now(),
    };
}

export async function adoPatIsValid(org, pat) {
    const auth = "Basic " + Buffer.from(`:${pat}`).toString("base64");
    const res = await fetch(
        `https://${org}.visualstudio.com/_apis/projects?api-version=7.1&$top=1`,
        { headers: { Authorization: auth }, redirect: "manual" },
    );
    return res.status === 200;
}
