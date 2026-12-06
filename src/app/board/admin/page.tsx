"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import { LoanCard } from "@/components/LoanCard";
import { Badge, Card, Empty, ErrorText, timeAgo, useAction } from "@/components/ui";

export default function Admin() {
  const me = useQuery(api.users.me);
  if (me === undefined) return <p className="text-sm text-muted">Loading…</p>;
  if (me?.role !== "admin") return <Empty>This page is for admins.</Empty>;
  return (
    <div className="space-y-8">
      <Failures />
      <Users />
      <AllLoans />
    </div>
  );
}

function Failures() {
  const failures = useQuery(api.automation.recentFailures);
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Automation problems</h2>
      {failures === undefined ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : failures.events.length === 0 && failures.deliveries.length === 0 ? (
        <Empty>Nothing has failed. The workflows are keeping up.</Empty>
      ) : (
        <Card>
          <ul className="space-y-2 text-sm">
            {failures.deliveries.map((d) => (
              <li key={d._id}>
                <Badge tone="red">Undelivered</Badge> <span className="font-mono text-xs">{d.event}</span> gave up after{" "}
                {d.attempts} attempts {timeAgo(d.at)}
                {d.lastError && <span className="block text-xs text-muted">{d.lastError}</span>}
              </li>
            ))}
            {failures.events.map((e) => (
              <li key={e._id}>
                <Badge tone="red">Failed</Badge> <span className="font-mono text-xs">{e.kind}</span> {timeAgo(e.at)}
                {e.detail && <span className="block text-xs text-muted">{e.detail}</span>}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  );
}

function Users() {
  const users = useQuery(api.users.list);
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Members</h2>
      {users === undefined ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-border">
            {users.map((u) => (
              <li key={u._id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span>
                  <span className="font-medium">{u.name}</span>
                  {u.role === "admin" && (
                    <>
                      {" "}
                      <Badge tone="gray">Admin</Badge>
                    </>
                  )}
                  <span className="block text-xs text-muted">{u.email ?? "no email"}</span>
                </span>
                <TrustedToggle userId={u._id} trusted={u.trustedLender} />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  );
}

function TrustedToggle({ userId, trusted }: { userId: Id<"users">; trusted: boolean }) {
  const setTrusted = useMutation(api.users.setTrustedLender);
  const { go, error, busy } = useAction(setTrusted);
  return (
    <span className="text-right">
      <label className="inline-flex items-center gap-2 text-xs">
        <input type="checkbox" checked={trusted} disabled={busy} onChange={(e) => void go({ userId, trusted: e.target.checked })} />
        Trusted Lender
      </label>
      <ErrorText>{error}</ErrorText>
    </span>
  );
}

function AllLoans() {
  const loans = useQuery(api.loans.all);
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">All loans</h2>
      {loans === undefined ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : loans.length === 0 ? (
        <Empty>No loans yet.</Empty>
      ) : (
        <ul className="space-y-3">
          {loans.map((loan) => (
            <li key={loan._id}>
              <LoanCard loan={loan} counterpart={`${loan.ownerName} → ${loan.borrowerName}`} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
