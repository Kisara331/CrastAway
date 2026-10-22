export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="40" height="40" rx="13" fill="currentColor" />
      <path
        d="M26 12a11 11 0 1 0 2 14"
        stroke="#ecf8e8"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="m19 21 11-10m-7 0h7v7"
        stroke="#b7e6c7"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
export default function Brand() {
  return (
    <span className="brand-wordmark">
      <BrandMark className="brand-symbol" />
      <span>
        Crast<span className="brand-away">Away</span>
        <span className="sr-only"> home</span>
      </span>
    </span>
  );
}
