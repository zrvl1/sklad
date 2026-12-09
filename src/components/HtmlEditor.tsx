"use client";

import { useEffect, useRef, useState } from "react";

/** HTML трохи розставлений по рядках — щоб у режимі коду було видно кожен пункт списку */
const pretty = (html: string) =>
  html
    .replace(/\s*(<(?:ul|ol|li|p|h[1-6]|table|tr)[\s>])/gi, "\n$1")
    .replace(/\s*(<\/(?:ul|ol)>)/gi, "\n$1")
    .replace(/^\n+/, "");

/**
 * Поле опису: «Текст» — редагуєте як у Word (Enter у списку додає новий пункт), «Код» — сирий HTML.
 * У форму йде HTML (прихованим полем name).
 */
export default function HtmlEditor({
  name,
  value,
  onChange,
  minHeight = 140,
}: {
  name: string;
  value: string;
  onChange: (html: string) => void;
  minHeight?: number;
}) {
  const [mode, setMode] = useState<"text" | "code">("text");
  const box = useRef<HTMLDivElement>(null);

  // значення змінили ззовні (переклад, шаблон, «скопіювати з RU») — оновити редактор, не збиваючи курсор під час набору
  useEffect(() => {
    const el = box.current;
    if (mode === "text" && el && el.innerHTML !== value) el.innerHTML = value;
  }, [value, mode]);

  const cmd = (c: string, arg?: string) => {
    box.current?.focus();
    document.execCommand(c, false, arg);
    if (box.current) onChange(box.current.textContent?.trim() ? box.current.innerHTML : "");
  };

  const btn = (label: string, title: string, onClick: () => void, active = false) => (
    <button
      type="button"
      className={`btn sm${active ? " primary" : ""}`}
      title={title}
      onMouseDown={(e) => e.preventDefault()} // не забирати фокус і виділення з тексту
      onClick={onClick}
    >
      {label}
    </button>
  );

  return (
    <div>
      <div className="row" style={{ gap: 4, marginBottom: 4 }}>
        {btn("Текст", "Редагувати як звичайний текст", () => setMode("text"), mode === "text")}
        {btn("Код HTML", "Показати й редагувати HTML", () => {
          setMode("code");
          onChange(pretty(value));
        }, mode === "code")}
        {mode === "text" && (
          <>
            <span style={{ width: 8 }} />
            {btn("• Список", "Маркований список (Enter — новий пункт)", () => cmd("insertUnorderedList"))}
            {btn("¶ Абзац", "Звичайний абзац", () => cmd("formatBlock", "p"))}
            {btn("Ж", "Жирний", () => cmd("bold"))}
            {btn("Очистити", "Прибрати жирний/курсив з виділеного", () => cmd("removeFormat"))}
          </>
        )}
      </div>
      {mode === "text" ? (
        <div
          ref={box}
          contentEditable
          suppressContentEditableWarning
          className="html-editor"
          onFocus={() => document.execCommand("defaultParagraphSeparator", false, "p")}
          onInput={(e) => {
            const el = e.target as HTMLDivElement;
            onChange(el.textContent?.trim() ? el.innerHTML : ""); // усе стерли — порожньо, а не «<br>»
          }}
          onPaste={(e) => {
            // вставляємо без чужих стилів і шрифтів
            e.preventDefault();
            document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
          }}
          style={{
            minHeight,
            maxHeight: 480,
            overflow: "auto",
            resize: "vertical",
            padding: "8px 10px",
            border: "1px solid var(--line, #d0d5dd)",
            borderRadius: 6,
            background: "var(--bg-input, #fff)",
            lineHeight: 1.45,
          }}
        />
      ) : (
        <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={10} style={{ width: "100%", fontFamily: "monospace", fontSize: 12 }} />
      )}
      <input type="hidden" name={name} value={value} />
    </div>
  );
}
