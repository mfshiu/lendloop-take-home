"use client";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { CATEGORIES, CONDITIONS, type Category, type Condition } from "@convex/model";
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
  useAction,
} from "@/components/ui";

type ToolFields = { name: string; category: Category; condition: Condition; description: string };

const BLANK: ToolFields = { name: "", category: "power_tools", condition: "good", description: "" };

export default function MyListings() {
  const tools = useQuery(api.tools.mine);
  const create = useMutation(api.tools.create);
  const [adding, setAdding] = useState(false);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">My listings</h1>
        {!adding && <Button onClick={() => setAdding(true)}>List a tool</Button>}
      </div>

      {adding && (
        <Card>
          <ToolForm
            initial={BLANK}
            submitLabel="List it"
            onSubmit={(fields) => create(fields)}
            onDone={() => setAdding(false)}
          />
        </Card>
      )}

      {tools === undefined ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : tools.length === 0 ? (
        !adding && <Empty>You haven&apos;t listed anything yet.</Empty>
      ) : (
        <ul className="space-y-3">
          {tools.map((tool) => (
            <li key={tool._id}>
              <ListingCard tool={tool} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ListingCard({
  tool,
}: {
  tool: ToolFields & { _id: Id<"tools">; availability: string; pendingRequests: number };
}) {
  const update = useMutation(api.tools.update);
  const remove = useMutation(api.tools.remove);
  const removing = useAction(remove);
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <Card>
        <ToolForm
          initial={tool}
          submitLabel="Save"
          onSubmit={(fields) => update({ toolId: tool._id, ...fields })}
          onDone={() => setEditing(false)}
        />
      </Card>
    );
  }
  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-medium">{tool.name}</h2>
          <p className="mt-1 text-xs text-muted">
            {categoryLabel(tool.category)} · {conditionLabel(tool.condition)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {tool.pendingRequests > 0 && (
            <Badge tone="amber">
              {tool.pendingRequests} pending {tool.pendingRequests === 1 ? "request" : "requests"}
            </Badge>
          )}
          <AvailabilityBadge value={tool.availability} />
        </div>
      </div>
      {tool.description && <p className="mt-2 text-sm">{tool.description}</p>}
      <div className="mt-3 flex gap-2">
        <Button variant="ghost" onClick={() => setEditing(true)}>
          Edit
        </Button>
        <Button
          variant="danger"
          disabled={removing.busy}
          onClick={() => {
            if (confirm(`Delete "${tool.name}"? Pending requests will be cancelled.`)) void removing.go({ toolId: tool._id });
          }}
        >
          Delete
        </Button>
      </div>
      <ErrorText>{removing.error}</ErrorText>
    </Card>
  );
}

function ToolForm({
  initial,
  submitLabel,
  onSubmit,
  onDone,
}: {
  initial: ToolFields;
  submitLabel: string;
  onSubmit: (fields: ToolFields) => Promise<unknown>;
  onDone: () => void;
}) {
  const [fields, setFields] = useState<ToolFields>({
    name: initial.name,
    category: initial.category,
    condition: initial.condition,
    description: initial.description,
  });
  const { go, error, busy } = useAction(onSubmit);
  const set = <K extends keyof ToolFields>(key: K, value: ToolFields[K]) => setFields((f) => ({ ...f, [key]: value }));

  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await go(fields)) onDone();
      }}
    >
      <Field label="Name">
        <input
          required
          minLength={2}
          maxLength={60}
          className={inputClass}
          placeholder="Cordless drill"
          value={fields.name}
          onChange={(e) => set("name", e.target.value)}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Category">
          <select className={inputClass} value={fields.category} onChange={(e) => set("category", e.target.value as Category)}>
            {Object.entries(CATEGORIES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Condition">
          <select className={inputClass} value={fields.condition} onChange={(e) => set("condition", e.target.value as Condition)}>
            {Object.entries(CONDITIONS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Description (optional)">
        <textarea
          rows={2}
          maxLength={280}
          className={inputClass}
          placeholder="Comes with two batteries and a charger."
          value={fields.description}
          onChange={(e) => set("description", e.target.value)}
        />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {submitLabel}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
      <ErrorText>{error}</ErrorText>
    </form>
  );
}
