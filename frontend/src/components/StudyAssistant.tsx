import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { request } from "../api";

export default function StudyAssistant({ minutes }: { minutes: number }) {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [question, setQuestion] = useState("");
  const [consent, setConsent] = useState(false);
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    request<{ available: boolean }>("/assistant/status")
      .then((data) => {
        if (active) setAvailable(data.available);
      })
      .catch(() => {
        if (active) setAvailable(false);
      });
    return () => {
      active = false;
    };
  }, []);
  async function ask(event: FormEvent) {
    event.preventDefault();
    if (busy || !consent) return;
    setBusy(true);
    setError("");
    setAnswer("");
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    try {
      const result = await request<{ answer: string }>("/assistant", {
        method: "POST",
        body: JSON.stringify({ question, minutes, today, consent }),
      });
      setAnswer(result.answer);
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "Please try again later.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="panel assistant-panel"
      id="assistant"
      aria-labelledby="assistant-title"
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="eyebrow">A FRESH PERSPECTIVE</p>
          <h2 id="assistant-title">Study Assistant</h2>
        </div>
        <span className="ai-label">✦ AI</span>
      </div>
      <p className="mt-3 text-sm leading-6 text-stone-600">
        Turn a busy week into a manageable next step. Ask for a plan, a task
        breakdown, or help deciding where to start.
      </p>
      {available === null && (
        <p role="status" className="mt-4 text-sm">
          Checking availability…
        </p>
      )}
      {available === false && (
        <p role="status" className="mt-4 rounded-lg bg-stone-100 p-3 text-sm">
          The AI assistant is currently unavailable. Your daily study plan still
          works.
        </p>
      )}
      <form onSubmit={ask} className="mt-5 space-y-4">
        <div className="flex flex-wrap gap-2">
          {[
            "Help me plan this study session.",
            "I feel behind. Where should I start?",
            "Break my hardest task into small steps.",
          ].map((prompt) => (
            <button
              type="button"
              className="prompt-chip"
              key={prompt}
              disabled={busy || !available}
              onClick={() => setQuestion(prompt)}
            >
              {prompt}
            </button>
          ))}
        </div>
        <label>
          Your question
          <textarea
            required
            rows={3}
            maxLength={1500}
            value={question}
            disabled={busy || !available}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="What would help you make progress today?"
          />
        </label>
        <p className="text-xs text-stone-500">
          Using {minutes} minutes from your study-time setting. Up to 20
          requests per day.
        </p>
        <label className="consent-row">
          <input
            type="checkbox"
            checked={consent}
            disabled={busy || !available}
            onChange={(e) => setConsent(e.target.checked)}
          />
          <span>
            Share my question and active assignment details with OpenAI to
            generate advice. Avoid including sensitive information.
          </span>
        </label>
        <button
          className="primary"
          disabled={!available || !consent || !question.trim() || busy}
        >
          {busy ? "Thinking through your plan…" : "Ask Study Assistant ↗"}
        </button>
      </form>
      {error && (
        <p role="alert" className="error-message">
          {error}
        </p>
      )}
      {busy && (
        <p role="status" className="mt-4 text-sm text-stone-500">
          This may take a few moments.
        </p>
      )}
      {answer && (
        <div className="assistant-answer" role="status">
          <p className="eyebrow">A SUGGESTED NEXT STEP</p>
          <p className="whitespace-pre-wrap break-words text-sm leading-7">
            {answer}
          </p>
          <p className="mt-4 border-t border-stone-200 pt-3 text-xs text-stone-500">
            AI advice can be inaccurate. Check the dates and time estimates.
            Your assignments have not been changed.
          </p>
        </div>
      )}
    </section>
  );
}
