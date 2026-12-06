"use client";

import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { LoanCard, type Loan } from "@/components/LoanCard";
import { Button, Empty, ErrorText, useAction } from "@/components/ui";

export default function IncomingRequests() {
  const loans = useQuery(api.loans.incoming);

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Incoming requests</h1>
      {loans === undefined ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : loans.length === 0 ? (
        <Empty>Nobody has asked to borrow your tools yet.</Empty>
      ) : (
        <ul className="space-y-3">
          {loans.map((loan) => (
            <li key={loan._id}>
              <LoanCard loan={loan} counterpart={`for ${loan.borrowerName}`}>
                <LenderActions loan={loan} />
              </LoanCard>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function LenderActions({ loan }: { loan: Loan }) {
  const decide = useMutation(api.loans.decide);
  const markReturned = useMutation(api.loans.markReturned);
  const deciding = useAction(decide);
  const returning = useAction(markReturned);

  if (loan.status === "requested") {
    return (
      <>
        <div className="flex gap-2">
          <Button disabled={deciding.busy} onClick={() => void deciding.go({ loanId: loan._id, decision: "approved" })}>
            Approve
          </Button>
          <Button
            variant="ghost"
            disabled={deciding.busy}
            onClick={() => void deciding.go({ loanId: loan._id, decision: "declined" })}
          >
            Decline
          </Button>
        </div>
        <ErrorText>{deciding.error}</ErrorText>
      </>
    );
  }
  if (loan.status === "approved") {
    return (
      <>
        <Button variant="ghost" disabled={returning.busy} onClick={() => void returning.go({ loanId: loan._id })}>
          Mark returned
        </Button>
        <ErrorText>{returning.error}</ErrorText>
      </>
    );
  }
  return null;
}
