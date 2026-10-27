import { useEffect, useState } from "react";
import type { Session } from "../calendar";
import { focusTiming, clockLabel } from "../focus";
export default function FocusTimer({ session }: { session: Session }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [session.id]);
  const time = focusTiming(session, now);
  return (
    <section className="focus-timer" aria-label="Focus session">
      <h3 className="font-semibold">Focus on one thing</h3>
      {time ? (
        <>
          <p
            className="focus-clock"
            role="timer"
            aria-label="Elapsed session time"
            aria-live="off"
          >
            {clockLabel(time.elapsed)}
          </p>
          <p className="text-sm text-stone-600">
            Elapsed since your recorded start
          </p>
          <progress
            aria-label="Session time progress"
            max={100}
            value={time.percent}
          />
          <p className="text-sm">
            {time.remaining
              ? clockLabel(time.remaining) + " until the scheduled end"
              : "Scheduled time reached. Finish when you are ready."}
          </p>
          <p className="mt-3 text-xs text-stone-500">
            Display uses your device clock. Finishing records the end on the
            server; closing this view does not pause the session.
          </p>
        </>
      ) : (
        <p className="mt-3 text-sm">
          Timing unavailable: a valid recorded start is needed. You can still
          finish your session.
        </p>
      )}
    </section>
  );
}
