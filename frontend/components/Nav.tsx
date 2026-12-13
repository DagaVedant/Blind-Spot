"use client";

import Link from "next/link";

export default function Nav() {
  return (
    <nav className="menu" aria-label="Pages">
      <Link className="brand" href="/">
        <img src="/icon.svg" alt="" width={24} height={24} />
        overflow
      </Link>
      <Link className="about" href="/about/">
        About
      </Link>
    </nav>
  );
}
