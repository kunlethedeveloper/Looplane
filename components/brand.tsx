import Link from "next/link";
import Image from "next/image";

export function Brand({ dark = false }: { dark?: boolean }) {
  return (
    <Link
      href="/"
      aria-label="Looplane home"
      className={`brand ${dark ? "brand-light" : ""}`}
    >
      <span className="brand-icon" aria-hidden="true">
        <Image
          src="/brand/looplane-mark.webp"
          alt=""
          width={34}
          height={34}
          unoptimized
        />
      </span>

      <span>
        looplane<span className="brand-dot">.</span>
      </span>
    </Link>
  );
}