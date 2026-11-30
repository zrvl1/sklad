"use client";

import { useEffect, useState } from "react";

/** Ліміт SalesDrive — сторінка сама оновиться, щойно знову можна */
export default function Retry({ seconds = 30 }: { seconds?: number }) {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    const t = setInterval(() => setLeft((s) => s - 1), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (left <= 0) location.reload();
  }, [left]);
  return (
    <button type="button" className="btn sm" onClick={() => location.reload()}>
      Оновлю сам через {Math.max(0, left)} с — або натисніть зараз
    </button>
  );
}
