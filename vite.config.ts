import { defineConfig, loadEnv, type Plugin, type ProxyOptions } from "vite";
import react from "@vitejs/plugin-react-swc";
import type { IncomingMessage, ServerResponse } from "node:http";

import {
    TTL_MS,
    adoPatIsValid,
    publicSession,
    sealSession,
    sessionFromCookieHeader,
    setCookieHeader,
} from "./netlify/functions/lib/session.mjs";

function readBody(req: IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        req.on("data", (c) => chunks.push(c));
        req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
        req.on("error", reject);
    });
}

function sendJson(
    res: ServerResponse,
    body: unknown,
    status = 200,
    extraHeaders: Record<string, string> = {},
) {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    for (const [k, v] of Object.entries(extraHeaders)) {
        res.setHeader(k, v);
    }
    res.end(JSON.stringify(body));
}

// Dev stand-in for netlify/functions/session.mjs.
function sessionDevPlugin(org: string): Plugin {
    return {
        name: "ado-session-dev",
        configureServer(server) {
            server.middlewares.use((req, res, next) => {
                if (
                    req.url?.startsWith("/ado-api") &&
                    !sessionFromCookieHeader(req.headers.cookie)?.pat
                ) {
                    sendJson(res, { message: "Not connected" }, 401);
                    return;
                }
                next();
            });
            server.middlewares.use("/session", (req, res, next) => {
                void (async () => {
                    const session = sessionFromCookieHeader(
                        req.headers.cookie,
                    );
                    const secure = false;

                    if (req.method === "GET") {
                        sendJson(res, publicSession(session));
                        return;
                    }

                    if (req.method === "DELETE") {
                        sendJson(
                            res,
                            { connected: false },
                            200,
                            {
                                "Set-Cookie": setCookieHeader("", {
                                    secure,
                                    clear: true,
                                }),
                            },
                        );
                        return;
                    }

                    if (req.method === "POST") {
                        let body: { pat?: string };
                        try {
                            body = JSON.parse(await readBody(req)) as {
                                pat?: string;
                            };
                        } catch {
                            sendJson(res, { error: "Invalid body." }, 400);
                            return;
                        }
                        const pat =
                            typeof body.pat === "string" ? body.pat.trim() : "";
                        if (!pat) {
                            sendJson(
                                res,
                                { error: "Enter your Personal Access Token." },
                                400,
                            );
                            return;
                        }
                        if (!(await adoPatIsValid(org, pat))) {
                            sendJson(
                                res,
                                {
                                    error: "That token was rejected — check it's correct and hasn't expired.",
                                },
                                401,
                            );
                            return;
                        }
                        const savedAt = Date.now();
                        sendJson(
                            res,
                            publicSession({
                                pat,
                                savedAt,
                                expiresAt: savedAt + TTL_MS,
                            }),
                            200,
                            {
                                "Set-Cookie": setCookieHeader(
                                    sealSession(pat, savedAt),
                                    { secure },
                                ),
                            },
                        );
                        return;
                    }

                    sendJson(res, { error: "Method not allowed." }, 405);
                })().catch(next);
            });
        },
    };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), "");
    const org = env.ADO_ORG || env.VITE_ADO_ORG || "aucklandtransport";
    if (env.SESSION_SECRET) {
        process.env.SESSION_SECRET = env.SESSION_SECRET;
    }

    const adoProxy: ProxyOptions = {
        target: `https://${org}.visualstudio.com`,
        changeOrigin: true,
        secure: true,
        rewrite: (path: string) => path.replace(/^\/ado-api/, ""),
        followRedirects: false,
        configure: (proxy) => {
            proxy.on("proxyReq", (proxyReq, req: IncomingMessage) => {
                const session = sessionFromCookieHeader(req.headers.cookie);
                const pat = session?.pat;
                if (pat) {
                    const token = Buffer.from(`:${pat}`).toString("base64");
                    proxyReq.setHeader("Authorization", `Basic ${token}`);
                }
                proxyReq.removeHeader("cookie");
            });
        },
    };

    return {
        plugins: [react(), sessionDevPlugin(org)],
        define: {
            "import.meta.env.VITE_ADO_ORG": JSON.stringify(org),
        },
        server: {
            proxy: {
                "/ado-api": adoProxy,
            },
        },
    };
});
