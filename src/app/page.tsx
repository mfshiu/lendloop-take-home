"use client";

import { api } from "@convex/_generated/api";
import { Show, SignInButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import Link from "next/link";
import { Button, Empty, categoryLabel } from "@/components/ui";

export default function Home() {
  const tools = useQuery(api.tools.listPublic);

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-12">
      <p className="text-sm font-semibold tracking-wide text-accent">LendLoop</p>
      <h1 className="mt-2 text-4xl font-bold tracking-tight">Borrow what you need. Lend what you don&apos;t.</h1>
      <p className="mt-3 text-muted">
        A tool-lending board for neighbors. List the drill you use twice a year, borrow a tent for the weekend.
      </p>

      <div className="mt-6">
        <Show when="signed-out">
          <SignInButton mode="modal" forceRedirectUrl="/board">
            <Button>Sign in to lend or borrow</Button>
          </SignInButton>
        </Show>
        <Show when="signed-in">
          <Link href="/board" className="inline-block rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-background">
            Open the board
          </Link>
        </Show>
      </div>

      <h2 className="mt-12 text-lg font-semibold">On the board now</h2>
      <div className="mt-3">
        {tools === undefined ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : tools.length === 0 ? (
          <Empty>No tools listed yet. Be the first to lend one.</Empty>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {tools.map((tool) => (
              <li key={tool._id} className="flex items-center justify-between px-4 py-3 text-sm">
                <span className="font-medium">{tool.name}</span>
                <span className="text-muted">{categoryLabel(tool.category)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
