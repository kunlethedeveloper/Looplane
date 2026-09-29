import Link from "next/link";
import { Waypoints } from "lucide-react";
export function Brand({ dark = false }: { dark?: boolean }) {
  return (
    <Link
      href="/"
      aria-label="Looplane home"
      className={`brand ${dark ? "brand-light" : ""}`}
    >
      <span className="brand-icon">
        <Waypoints size={23} strokeWidth={2.1} />
      </span>
      <span>
        looplane<span className="brand-dot">.</span>
      </span>
    </Link>
  );
}
