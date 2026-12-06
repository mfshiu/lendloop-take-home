"use client";

import type { FunctionReturnType } from "convex/server";
import type { ReactNode } from "react";
import type { api } from "@convex/_generated/api";
import { ActivityLine, Card, StatusBadge, formatRange } from "./ui";

export type Loan = FunctionReturnType<typeof api.loans.myRequests>[number];

/** One loan with its status, dates, who is on the other side, and the automation activity line. */
export function LoanCard({ loan, counterpart, children }: { loan: Loan; counterpart: string; children?: ReactNode }) {
  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-medium">{loan.toolName}</h2>
          <p className="mt-1 text-xs text-muted">
            {formatRange(loan.startDate, loan.endDate)} · {counterpart}
          </p>
        </div>
        <StatusBadge status={loan.status} overdue={loan.overdue} />
      </div>
      {children && <div className="mt-3">{children}</div>}
      <ActivityLine activity={loan.activity} />
    </Card>
  );
}
