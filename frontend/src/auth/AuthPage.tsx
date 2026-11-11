import { ThemeToggle } from "../Theme";
import Brand from "../components/Brand";
import Icon from "../components/Icon";
import { useState } from "react";
import type { FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { supabase } from "./supabase";
import { useAuth } from "./AuthProvider";

type Mode = "login" | "signup" | "forgot" | "reset";
const titles = {
  login: "Welcome back.",
  signup: "Make space for your best work.",
  forgot: "Let’s get you back in.",
  reset: "Choose a new password.",
};
const buttons = {
  login: "Log in",
  signup: "Create account",
  forgot: "Send reset link",
  reset: "Save new password",
};

export function authMessage(error: unknown) {
  const code = (error as { code?: string })?.code;
  if (code === "invalid_credentials")
    return "That email and password don’t match. Please try again.";
  if (code === "email_not_confirmed")
    return "Please verify your email before logging in. You can resend the link below.";
  if (code === "weak_password")
    return "Choose a stronger password with at least 12 characters.";
  if (code === "same_password")
    return "Choose a password different from your current password.";
  if (
    code === "over_email_send_rate_limit" ||
    code === "over_request_rate_limit"
  )
    return "Too many attempts. Please wait a little before trying again.";
  return "We couldn’t complete that request. Check your connection and try again.";
}

export default function AuthPage({ mode }: { mode: Mode }) {
  const { session, recovery, error: sessionError } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [finished, setFinished] = useState(false);
  const callbackError = [
    window.location.hash.slice(1),
    window.location.search,
  ].some((part) => {
    const params = new URLSearchParams(part);
    return params.has("error") || params.has("error_code");
  });
  // The SDK clears a successful implicit callback. A rejected callback can
  // leave credentials in the fragment while preserving an older session.
  const pendingFragment = new URLSearchParams(window.location.hash.slice(1));
  const validReset =
    recovery &&
    !!session &&
    !callbackError &&
    !pendingFragment.has("access_token") &&
    !pendingFragment.has("type");
  const newPassword = mode === "signup" || mode === "reset";
  if (session && (mode === "login" || mode === "signup"))
    return <Navigate to="/dashboard" replace />;

  async function leaveRecovery() {
    if (!supabase || busy) return;
    setBusy(true);
    setError("");
    try {
      const { error } = await supabase.auth.signOut({ scope: "local" });
      if (error) throw error;
      if (saved) setFinished(true);
      else navigate("/login", { replace: true });
    } catch {
      setError("Could not sign out. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!supabase || busy || (mode === "reset" && (!validReset || saved)))
      return;
    setError("");
    setNotice("");
    if (mode === "signup" && !name.trim()) {
      setError("Please enter your full name.");
      return;
    }
    if (newPassword && password.length < 12) {
      setError("Use at least 12 characters for your password.");
      return;
    }
    if (newPassword && password !== confirm) {
      setError("Your passwords don’t match. Please try again.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { full_name: name.trim() },
            emailRedirectTo: `${window.location.origin}/dashboard`,
          },
        });
        if (error) throw error;
        setPassword("");
        setConfirm("");
        setNotice(
          "Check your inbox for a verification link. If you already have an account, log in or reset your password.",
        );
      } else if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        navigate("/dashboard", { replace: true });
      } else if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(
          email.trim(),
          { redirectTo: `${window.location.origin}/reset-password` },
        );
        if (error) throw error;
        setNotice(
          "If an account exists for that address, you’ll receive a password reset link. Check your spam folder too.",
        );
      } else {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        setPassword("");
        setConfirm("");
        setSaved(true);
        setNotice("Your password has been updated.");
        const result = await supabase.auth.signOut({ scope: "local" });
        if (result.error) {
          setError("Your password was saved. Retry signing out to finish.");
        } else {
          setFinished(true);
        }
      }
    } catch (failure) {
      setError(authMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (!supabase || busy) return;
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Enter your email address first.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: email.trim(),
        options: { emailRedirectTo: `${window.location.origin}/dashboard` },
      });
      if (error) throw error;
      setNotice(
        "If your account needs verification, a new link is on its way.",
      );
    } catch (failure) {
      setError(authMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-layout">
      <section className="auth-story">
        {mode === "reset" ? (
          <div className="brand">
            <Brand />
          </div>
        ) : (
          <Link to="/login" className="brand">
            <Brand />
          </Link>
        )}
        <div className="auth-story-content">
          <p className="eyebrow">A CLEARER HEAD. A CALMER SEMESTER.</p>
          <h1>
            Less procrastination.
            <br />
            <span>More progress.</span>
          </h1>
          <p className="auth-description">
            Big deadlines. Small steps. Bring your assignments together and find
            a study rhythm that feels like you.
          </p>
          <div className="auth-preview" aria-hidden="true">
            <div className="preview-heading">
              <span className="preview-spark">
                <Icon name="spark" />
              </span>
              <div>
                <strong>A little clarity changes everything.</strong>
                <p>Your study rhythm, with CrastAway.</p>
              </div>
            </div>
            <div className="preview-step">
              <span>
                <Icon name="assignments" />
              </span>
              <div>
                <strong>Get it out of your head.</strong>
                <p>One home for every assignment.</p>
              </div>
              <Icon name="check" />
            </div>
            <div className="preview-step">
              <span>
                <Icon name="spark" />
              </span>
              <div>
                <strong>Find your next step.</strong>
                <p>A study plan that fits your day.</p>
              </div>
              <Icon name="arrow" />
            </div>
            <div className="preview-step">
              <span>
                <Icon name="leaf" />
              </span>
              <div>
                <strong>Make room for progress.</strong>
                <p>Small wins, at your own pace.</p>
              </div>
            </div>
          </div>
        </div>
        <p className="auth-footer">
          Built for student life. Designed for your next step.
        </p>
      </section>
      <section className="auth-form-panel">
        <div className="auth-form-wrap">
          <div className="auth-theme-control">
            <ThemeToggle />
          </div>
          <p className="eyebrow">
            {mode === "signup" ? "YOUR FRESH START" : "YOUR CRASTAWAY SPACE"}
          </p>
          <h2>{titles[mode]}</h2>
          <p className="mt-3 text-sm text-stone-600">
            {mode === "forgot"
              ? "Enter your email and we’ll send you a reset link."
              : mode === "signup"
                ? "Create your private planner and make room for what matters."
                : mode === "reset"
                  ? "A long, unique password helps keep your planner private."
                  : "Pick up where you left off. One small step is all it takes."}
          </p>
          {!supabase && (
            <p role="alert" className="error-message">
              Account access is being set up. Please try again later.
            </p>
          )}
          {!saved && (callbackError || (mode === "reset" && !validReset)) && (
            <p role="alert" className="error-message">
              This link is invalid or has expired.{" "}
              <Link to="/forgot-password" className="text-link">
                Request a new password reset link.
              </Link>
            </p>
          )}
          {(error || sessionError) && (
            <p role="alert" className="error-message">
              {error || sessionError}
            </p>
          )}
          {notice && (
            <div role="status" className="success-message">
              {notice}
              {finished && (
                <Link to="/login" replace className="text-link block mt-3">
                  Sign in with your new password
                </Link>
              )}
            </div>
          )}
          <form hidden={saved} onSubmit={submit} className="mt-7 space-y-5">
            <fieldset
              disabled={busy || !supabase || (mode === "reset" && !validReset)}
              className="space-y-5"
            >
              {mode === "signup" && (
                <label>
                  Full name
                  <input
                    required
                    autoComplete="name"
                    maxLength={100}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
              )}
              {mode !== "reset" && (
                <label>
                  Email address
                  <input
                    required
                    type="email"
                    autoComplete="email"
                    maxLength={254}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@college.edu"
                  />
                </label>
              )}
              {mode !== "forgot" && (
                <label>
                  {mode === "reset" ? "New password" : "Password"}
                  <input
                    aria-label={mode === "reset" ? "New password" : "Password"}
                    required
                    type="password"
                    autoComplete={
                      newPassword ? "new-password" : "current-password"
                    }
                    minLength={newPassword ? 12 : undefined}
                    maxLength={128}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  {newPassword && (
                    <span className="mt-2 block text-xs text-stone-500">
                      At least 12 characters. A memorable phrase works well.
                    </span>
                  )}
                </label>
              )}
              {newPassword && (
                <label>
                  Confirm password
                  <input
                    required
                    type="password"
                    autoComplete="new-password"
                    maxLength={128}
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                  />
                </label>
              )}
              {mode === "login" && (
                <Link
                  to="/forgot-password"
                  className="text-link block text-right"
                >
                  Forgot password?
                </Link>
              )}
              <button className="primary w-full" type="submit">
                {busy ? "Please wait…" : buttons[mode]}
              </button>
            </fieldset>
          </form>
          {(mode === "login" || mode === "signup") && (
            <button
              className="text-link mt-4"
              disabled={busy || !supabase}
              onClick={resend}
            >
              Resend verification email
            </button>
          )}
          {mode === "reset" ? (
            !finished && (
              <button
                type="button"
                className="text-link mt-7"
                disabled={busy}
                onClick={leaveRecovery}
              >
                {saved ? "Retry sign-out" : "Cancel and return to login"}
              </button>
            )
          ) : (
            <p className="mt-7 border-t border-stone-200 pt-6 text-sm text-stone-600">
              {mode === "login" ? (
                <>
                  New here?{" "}
                  <Link className="text-link" to="/signup">
                    Create an account
                  </Link>
                </>
              ) : (
                <>
                  Already have an account?{" "}
                  <Link className="text-link" to="/login">
                    Log in
                  </Link>
                </>
              )}
            </p>
          )}
        </div>
      </section>
    </main>
  );
}
