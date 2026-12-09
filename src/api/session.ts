// Client session API. The PAT is posted once to /session and stored in an
// HttpOnly cookie by the server. This module never persists the token and
// never reads it back — only { connected, savedAt, expiresAt }.

export interface SessionStatus {
    connected: boolean;
    savedAt?: number;
    expiresAt?: number;
    remainingMs?: number;
}

async function readStatus(res: Response): Promise<SessionStatus> {
    const data = (await res.json()) as SessionStatus & { error?: string };
    if (!res.ok) {
        throw new Error(data.error || `Session request failed (${res.status})`);
    }
    return data;
}

/** Whether the server already has a PAT for this browser. Never returns the token. */
export async function fetchSession(): Promise<SessionStatus> {
    const res = await fetch("/session", { credentials: "include" });
    return readStatus(res);
}

/** Validate + store a PAT on the server. Returns connected: true, not the PAT. */
export async function createSession(pat: string): Promise<SessionStatus> {
    const res = await fetch("/session", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pat }),
    });
    return readStatus(res);
}

/** Clear the server session cookie. */
export async function destroySession(): Promise<void> {
    await fetch("/session", { method: "DELETE", credentials: "include" });
}
