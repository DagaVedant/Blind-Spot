"use client";

import { Search as Glass } from "lucide-react";
import { useId, useState } from "react";
import type { Hospital } from "../lib/types.ts";

export default function Search({
  hospitals,
  onPick,
  label,
}: {
  hospitals: Hospital[];
  onPick: (id: string) => void;
  label: string;
}) {
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const list = useId();
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = words.length
    ? hospitals
        .filter((h) => words.every((w) => `${h.name} ${h.city} ${h.state}`.toLowerCase().includes(w)))
        .slice(0, 8)
    : [];
  const pick = (id: string) => {
    setText("");
    onPick(id);
  };
  return (
    <div className="search">
      <Glass className="search-icon" aria-hidden="true" />
      <input
        type="search"
        role="combobox"
        aria-label={label}
        aria-expanded={hits.length > 0}
        aria-controls={list}
        aria-activedescendant={hits[active] ? list + hits[active].id : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        placeholder={label}
        enterKeyHint="search"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const step = e.key === "ArrowDown" ? 1 : -1;
            setActive((a) => (a + step + hits.length) % (hits.length || 1));
          } else if (e.key === "Enter" && hits[active]) pick(hits[active].id);
          else if (e.key === "Escape") setText("");
        }}
      />
      <ul id={list} role="listbox" aria-label="Matching hospitals" hidden={!hits.length}>
        {hits.map((h, i) => (
          <li key={h.id} id={list + h.id} role="option" aria-selected={i === active} onClick={() => pick(h.id)}>
            {h.name}
            <span>
              {h.city}, {h.state}
            </span>
          </li>
        ))}
      </ul>
      {words.length > 0 && !hits.length && <p className="muted small">No hospital or town matches.</p>}
    </div>
  );
}
