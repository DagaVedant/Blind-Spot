"use client";

import Link from "next/link";

export default function Nav() {
  return (
    <nav className="menu" aria-label="Pages">
      <Link className="brand" href="/">
        CyberDivert
      </Link>
      <Link className="about" href="/about/">
        About
      </Link>
    </nav>
  );
}
