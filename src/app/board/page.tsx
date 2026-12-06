"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { CATEGORIES, type Category } from "@convex/model";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import {
  AvailabilityBadge,
  Badge,
  Button,
  Card,
  Empty,
  ErrorText,
  Field,
  categoryLabel,
  conditionLabel,
  inputClass,
  todayUtc,
  useAction,
} from "@/components/ui";

export default function AllTools() {
  const [category, setCategory] = useState<Category | "">("");
  const tools = useQuery(api.tools.listAll, category ? { category } : {});
  const me = useQuery(api.users.me);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="whitespace-nowrap text-xl font-semibold">All tools</h1>
        <select
          aria-label="Filter by category"
          className={`${inputClass} max-w-52`}
          value={category}
          onChange={(e) => setCategory(e.target.value as Category | "")}
        >
          <option value="">All categories</option>
          {Object.entries(CATEGORIES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {tools === undefined ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : tools.length === 0 ? (
        <Empty>{category ? "Nothing in this category yet." : "No tools listed yet."}</Empty>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {tools.map((tool) => (
            <li key={tool._id}>
              <Card className="h-full">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-medium">{tool.name}</h2>
                  <AvailabilityBadge value={tool.availability} />
                </div>
                <p className="mt-1 text-xs text-muted">
                  {categoryLabel(tool.category)} · {conditionLabel(tool.condition)}
                </p>
                {tool.description && <p className="mt-2 text-sm">{tool.description}</p>}
                <p className="mt-3 flex items-center gap-2 text-xs text-muted">
                  {tool.isMine ? "Your listing" : `Lent by ${tool.ownerName}`}
                  {tool.ownerTrusted && <Badge tone="green">Trusted Lender</Badge>}
                </p>
                {!tool.isMine && <RequestForm toolId={tool._id} />}
                {me?.role === "admin" && <AdminRemove toolId={tool._id} />}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RequestForm({ toolId }: { toolId: Id<"tools"> }) {
  const request = useMutation(api.loans.request);
  const { go, error, busy } = useAction(request);
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [startDate, setStartDate] = useState(todayUtc());
  const [endDate, setEndDate] = useState(todayUtc());

  if (sent) return <p className="mt-3 text-sm text-accent">Request sent. You&apos;ll find it under My requests.</p>;
  if (!open) {
    return (
      <Button variant="ghost" className="mt-3" onClick={() => setOpen(true)}>
        Request to borrow
      </Button>
    );
  }
  return (
    <form
      className="mt-3 space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await go({ toolId, startDate, endDate })) setSent(true);
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <Field label="From">
          <input type="date" required className={inputClass} min={todayUtc()} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
        <Field label="Until">
          <input type="date" required className={inputClass} min={startDate} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </Field>
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          Send request
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
      <ErrorText>{error}</ErrorText>
    </form>
  );
}

function AdminRemove({ toolId }: { toolId: Id<"tools"> }) {
  const remove = useMutation(api.tools.remove);
  const { go, error, busy } = useAction(remove);
  return (
    <div className="mt-3 border-t border-border pt-3">
      <Button
        variant="danger"
        disabled={busy}
        onClick={() => {
          if (confirm("Remove this listing for everyone? Pending requests will be cancelled.")) void go({ toolId });
        }}
      >
        Remove listing (admin)
      </Button>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
