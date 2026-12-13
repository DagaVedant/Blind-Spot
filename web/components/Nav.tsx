"use client";

import Link from "next/link";
import { useScenario } from "../lib/store";

export default function Nav() {
  const { query } = useScenario();
  return (
    <nav className="menu" aria-label="Pages">
      <Link className="brand" href={"/" + query({ sel: null })}>
        CyberDivert
      </Link>
    </nav>
  );
}
