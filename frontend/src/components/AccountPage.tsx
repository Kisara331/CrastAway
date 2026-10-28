import { ThemeSettings } from "../Theme";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { supabase } from "../auth/supabase";
export default function AccountPage() {
  const { session } = useAuth();
  const [name, setName] = useState(
    String(session?.user.user_metadata.full_name || ""),
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  return (
    <div className="max-w-2xl">
      <p className="eyebrow">YOUR CRASTAWAY ACCOUNT</p>
      <h1>Account settings</h1>
      <p className="mt-3 text-stone-600">
        Your space, your pace. Keep the essentials up to date.
      </p>
      <section className="panel mt-8">
        <h2>Your profile</h2>
        <form
          className="mt-5 space-y-5"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError("");
            setNotice("");
            try {
              const result = await supabase!.auth.updateUser({
                data: { full_name: name.trim() },
              });
              if (result.error) throw result.error;
              setNotice("Your name has been updated.");
            } catch {
              setError("Could not update your name. Please try again.");
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Full name
            <input
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            Email address
            <input readOnly value={session?.user.email || ""} />
          </label>
          <button className="primary" disabled={busy || !name.trim()}>
            {busy ? "Saving…" : "Save profile"}
          </button>
        </form>
        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="success-message" role="status">
            {notice}
          </p>
        )}
      </section>
      <ThemeSettings />
      <section className="panel mt-5">
        <h2>Security & privacy</h2>
        <p className="mt-3 text-sm leading-6 text-stone-500">
          Your assignments belong to your account. AI only receives assignment
          details when you ask it to generate a plan or breakdown and allow
          sharing.
        </p>
        <Link to="/forgot-password" className="text-link mt-5 inline-block">
          Send a password reset link →
        </Link>
      </section>
    </div>
  );
}
