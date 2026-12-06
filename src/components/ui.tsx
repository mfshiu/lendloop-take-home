"use client";

import { ConvexError } from "convex/values";
import { useState, type ReactNode } from "react";
import { CATEGORIES, CONDITIONS, type Category, type Condition } from "@convex/model";

export const categoryLabel = (c: Category) => CATEGORIES[c];
export const conditionLabel = (c: Condition) => CONDITIONS[c];

export function errorMessage(error: unknown): string {
  if (error instanceof ConvexError) return String(error.data);
  return "Something went wrong. Please try again.";
}

/** Runs a mutation and keeps its error message for the form to show. */
export function useAction<A extends unknown[]>(run: (...args: A) => Promise<unknown>) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function go(...args: A): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await run(...args);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { go, error, busy };
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-border bg-card p-4 ${className}`}>{children}</div>;
}

export function Button({
  children,
  variant = "primary",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger" }) {
  const styles = {
    primary: "bg-accent text-background hover:opacity-90",
    ghost: "border border-border hover:bg-border/50",
    danger: "border border-danger/40 text-danger hover:bg-danger-soft",
  }[variant];
  return (
    <button
      {...props}
      className={`rounded-lg px-3 py-1.5 text-sm font-medium transition disabled:opacity-50 ${styles} ${props.className ?? ""}`}
    >
      {children}
    </button>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <p className="mt-2 text-sm text-danger" role="alert">{children}</p>;
}

type Tone = "green" | "amber" | "red" | "gray";

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  const styles = {
    green: "bg-accent-soft text-accent",
    amber: "bg-warn-soft text-warn",
    red: "bg-danger-soft text-danger",
    gray: "bg-border/60 text-muted",
  }[tone];
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${styles}`}>{children}</span>;
}

const AVAILABILITY: Record<string, [Tone, string]> = {
  available: ["green", "Available"],
  reserved: ["amber", "Reserved"],
  on_loan: ["gray", "On loan"],
};

export function AvailabilityBadge({ value }: { value: string }) {
  const [tone, label] = AVAILABILITY[value] ?? ["gray", value];
  return <Badge tone={tone}>{label}</Badge>;
}

const STATUS: Record<string, [Tone, string]> = {
  requested: ["amber", "Requested"],
  approved: ["green", "Approved"],
  declined: ["red", "Declined"],
  cancelled: ["gray", "Cancelled"],
  returned: ["gray", "Returned"],
};

export function StatusBadge({ status, overdue }: { status: string; overdue?: boolean }) {
  if (overdue) return <Badge tone="red">Overdue</Badge>;
  const [tone, label] = STATUS[status] ?? ["gray", status];
  return <Badge tone={tone}>{label}</Badge>;
}

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

export function timeAgo(at: number, now: number = Date.now()): string {
  const minutes = Math.round((at - now) / 60_000);
  if (Math.abs(minutes) < 60) return relative.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return relative.format(hours, "hour");
  return relative.format(Math.round(hours / 24), "day");
}

const ACTIVITY: Record<string, Record<string, string>> = {
  request_notification: { sent: "Notification sent", failed: "Notification failed" },
  overdue_reminder: { sent: "Reminder sent", failed: "Reminder failed" },
  webhook_delivery: { failed: "Couldn't reach the automation service" },
  workflow_error: { failed: "Automation error" },
};

/** The bonus line: what the automations last did for this loan. */
export function ActivityLine({ activity }: { activity: { kind: string; status: string; at: number }[] }) {
  if (activity.length === 0) return null;
  return (
    <ul className="mt-2 space-y-0.5 text-xs text-muted">
      {activity.map((a, i) => (
        <li key={i} className={a.status === "failed" ? "text-danger" : undefined}>
          {ACTIVITY[a.kind]?.[a.status] ?? `${a.kind} ${a.status}`} {timeAgo(a.at)}
        </li>
      ))}
    </ul>
  );
}

export function formatRange(startDate: string, endDate: string): string {
  return startDate === endDate ? startDate : `${startDate} → ${endDate}`;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted">{children}</p>;
}

export const inputClass =
  "w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm outline-none focus:border-accent";

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-muted">{label}</span>
      {children}
    </label>
  );
}

/** Today as YYYY-MM-DD in UTC, the same calendar the server checks against. */
export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}
