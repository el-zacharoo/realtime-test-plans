export interface SessionStatus {
    connected: boolean;
    savedAt?: number;
    expiresAt?: number;
    remainingMs?: number;
    error?: string;
}

async function readStatus(response: Response): Promise<SessionStatus> {
    const text = await response.text();
    let data: SessionStatus | null = null;
    if (text.trim()) {
        try {
            data = JSON.parse(text) as SessionStatus;
        } catch {
            data = null;
        }
    }
    if (!data) {
        throw new Error(
            response.status === 404
                ? "This site can't save the token yet. The session service isn't deployed."
                : `Session request failed (${response.status}).`,
        );
    }
    if (!response.ok) {
        throw new Error(data.error || `Session request failed (${response.status})`);
    }
    return data;
}

export async function fetchSession(): Promise<SessionStatus> {
    const response = await fetch("/session", { credentials: "include" });
    return readStatus(response);
}

export async function createSession(pat: string): Promise<SessionStatus> {
    const response = await fetch("/session", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pat }),
    });
    return readStatus(response);
}

export async function destroySession(): Promise<void> {
    await fetch("/session", { method: "DELETE", credentials: "include" });
}
