"use client";
export default function Failed({ reset }: { reset: () => void }) {
  return <div className="s-wrap s-lost"><h1>This page could not be loaded</h1><p>Please try again in a moment.</p><button type="button" className="s-btn main" onClick={reset}>Try again</button></div>;
}
