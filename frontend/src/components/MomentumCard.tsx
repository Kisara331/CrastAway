import Icon from "./Icon";
export default function MomentumCard({
  completed,
  total,
  loading,
}: {
  completed: number;
  total: number;
  loading: boolean;
}) {
  const percent = total ? Math.round((completed / total) * 100) : 0;
  return (
    <section className="momentum-card" aria-labelledby="momentum-title">
      <div className="section-heading">
        <h2 id="momentum-title">Your momentum</h2>
        <Icon name="leaf" />
      </div>
      {loading ? (
        <p className="mt-5 text-sm text-stone-600">
          Your progress will appear when assignments load.
        </p>
      ) : (
        <>
          <div className="momentum-center">
            <svg
              viewBox="0 0 120 120"
              className="momentum-ring"
              role="img"
              aria-label={completed + " of " + total + " assignments completed"}
            >
              <circle className="ring-track" cx="60" cy="60" r="50" />
              <circle
                className="ring-value"
                cx="60"
                cy="60"
                r="50"
                pathLength="100"
                strokeDasharray={percent + " 100"}
              />
              <text x="60" y="59" textAnchor="middle" className="ring-number">
                {percent}%
              </text>
              <text x="60" y="78" textAnchor="middle" className="ring-caption">
                complete
              </text>
            </svg>
            <p className="font-semibold">
              {total
                ? completed === total
                  ? "Look at you go."
                  : completed
                    ? "Small wins add up."
                    : "Your next small win awaits."
                : "It starts with one step."}
            </p>
            <p className="mt-1 text-xs text-stone-600">
              {total
                ? completed + " of " + total + " assignments complete"
                : "Add an assignment to start your momentum."}
            </p>
          </div>
          <p className="momentum-note">
            {total && completed === total
              ? "You’ve cleared your list. Make a little space for yourself."
              : "Progress at your pace. A small step today is still a step forward."}
          </p>
        </>
      )}
    </section>
  );
}
