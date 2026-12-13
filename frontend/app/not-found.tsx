import Link from "next/link";

export default function NotFound() {
  return (
    <div className="page">
      <h1>Page not found</h1>
      <p>This address does not match a page in CyberDivert.</p>
      <p>
        <Link className="button primary" href="/">Go to the map</Link>
      </p>
    </div>
  );
}
