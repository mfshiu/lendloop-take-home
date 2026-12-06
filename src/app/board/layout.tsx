"use client";

import { api } from "@convex/_generated/api";
import { SignInButton, UserButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Badge, Button } from "@/components/ui";
import { useStoreUser } from "@/components/useStoreUser";

const TABS = [
  { href: "/board", label: "All tools" },
  { href: "/board/listings", label: "My listings" },
  { href: "/board/requests", label: "My requests" },
  { href: "/board/incoming", label: "Incoming requests" },
];

export default function BoardLayout({ children }: { children: ReactNode }) {
  const { isLoading, isAuthenticated } = useStoreUser();
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  const pathname = usePathname();
  const tabs = me?.role === "admin" ? [...TABS, { href: "/board/admin", label: "Admin" }] : TABS;

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6">
      <header className="flex items-center justify-between gap-4">
        <Link href="/" className="text-lg font-bold tracking-tight">
          Lend<span className="text-accent">Loop</span>
        </Link>
        <div className="flex items-center gap-3 text-sm">
          {me?.trustedLender && <Badge tone="green">Trusted Lender</Badge>}
          {me && <span className="text-muted">Hi, {me.name.split(" ")[0]}</span>}
          <UserButton />
        </div>
      </header>

      <nav className="mt-5 flex gap-1 overflow-x-auto border-b border-border text-sm">
        {tabs.map((tab) => {
          const active = pathname === tab.href;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`whitespace-nowrap border-b-2 px-3 py-2 ${
                active ? "border-accent font-medium" : "border-transparent text-muted hover:text-foreground"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>

      <main className="mt-6">
        {isLoading ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : !isAuthenticated ? (
          <div className="space-y-3">
            <p className="text-sm text-muted">Sign in to see the board.</p>
            <SignInButton mode="modal">
              <Button>Sign in</Button>
            </SignInButton>
          </div>
        ) : (
          children
        )}
      </main>
    </div>
  );
}
