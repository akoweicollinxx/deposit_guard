"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

const LINKS = [
  { href: "/", label: "New order" },
  { href: "/orders", label: "Orders" },
  { href: "/kitchen", label: "Kitchen" },
];

export function NavLinks() {
  const path = usePathname();
  const router = useRouter();
  return (
    <nav className="nav">
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className={path === l.href ? "active" : ""}>
          {l.label}
        </Link>
      ))}
      <button
        onClick={async () => {
          await fetch("/api/login", { method: "DELETE" });
          router.push("/login");
        }}
      >
        Sign out
      </button>
    </nav>
  );
}
