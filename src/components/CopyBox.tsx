"use client";

import { useState } from "react";

/** Текст у полі + кнопка «Скопіювати» */
export default function CopyBox({ text, rows = 10 }: { text: string; rows?: number }) {
  const [done, setDone] = useState(false);
  return (
    <div>
      <textarea readOnly value={text} rows={rows} style={{ width: "100%", fontFamily: "monospace", fontSize: 12 }} onFocus={(e) => e.currentTarget.select()} />
      <button
        type="button"
        className="btn primary"
        onClick={async () => {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        }}
      >
        {done ? "Скопійовано ✓" : "Скопіювати"}
      </button>
    </div>
  );
}
