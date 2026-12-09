import { useState, type FormEvent } from "react";
import { createSession } from "../api/session";

interface ConnectScreenProps {
    error?: string | null;
    onConnected: () => void;
}

export function ConnectScreen({ error: initialError, onConnected }: ConnectScreenProps) {
    const [pat, setPat] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(initialError ?? null);

    const onSubmit = async (event: FormEvent) => {
        event.preventDefault();
        if (!pat.trim()) {
            setError("Enter your personal access token.");
            return;
        }
        setSubmitting(true);
        setError(null);
        try {
            await createSession(pat.trim());
            onConnected();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Couldn't connect to Azure DevOps.");
            setSubmitting(false);
        }
    };

    return (
        <main className="gate">
            <form className="card connect" onSubmit={onSubmit}>
                <p className="eyebrow">RealTime</p>
                <h1>Connect to Azure DevOps</h1>
                <p className="lede">
                    This view reads the RealTime test plan with the same kind of personal access token as the release
                    dashboard. Work Items (Read) is enough, scoped to the aucklandtransport organisation.
                </p>
                <label htmlFor="ado-pat">Personal access token</label>
                <input
                    id="ado-pat"
                    type="password"
                    autoComplete="current-password"
                    placeholder="Paste your token"
                    value={pat}
                    disabled={submitting}
                    autoFocus
                    onChange={(event) => {
                        setPat(event.target.value);
                        setError(null);
                    }}
                />
                {error ? (
                    <p className="alert" role="alert">
                        {error}
                    </p>
                ) : null}
                <button className="primary" type="submit" disabled={submitting}>
                    {submitting ? "Checking…" : "Connect"}
                </button>
                <a
                    href="https://aucklandtransport.visualstudio.com/_usersSettings/tokens"
                    target="_blank"
                    rel="noreferrer">
                    Create an organisation-scoped token
                </a>
            </form>
        </main>
    );
}
