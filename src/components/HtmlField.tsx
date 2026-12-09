"use client";

import { useState } from "react";
import HtmlEditor from "./HtmlEditor";

/** HtmlEditor зі своїм станом — для серверних сторінок (чернетки описів) */
export default function HtmlField({ name, defaultValue, minHeight }: { name: string; defaultValue: string; minHeight?: number }) {
  const [v, setV] = useState(defaultValue);
  return <HtmlEditor name={name} value={v} onChange={setV} minHeight={minHeight} />;
}
