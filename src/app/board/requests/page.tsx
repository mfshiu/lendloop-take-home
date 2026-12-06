"use client";

import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { LoanCard, type Loan } from "@/components/LoanCard";
import { Button, Empty, ErrorText, useAction } from "@/components/ui";

export default function MyRequests() {
  const loans = useQuery(api.loans.myRequests);

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">My requests</h1>
      {loans === undefined ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : loans.length === 0 ? (
        <Empty>You haven&apos;t asked to borrow anything yet.</Empty>
      ) : (
        <ul className="space-y-3">
          {loans.map((loan) => (
            <li key={loan._id}>
              <LoanCard loan={loan} counterpart={`from ${loan.ownerName}`}>
                {loan.status === "requested" && <CancelButton loan={loan} />}
                {loan.overdue && (
                  <p className="text-sm text-danger">This was due back on {loan.endDate}. Please return it to {loan.ownerName}.</p>
                )}
              </LoanCard>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CancelButton({ loan }: { loan: Loan }) {
  const cancel = useMutation(api.loans.cancel);
  const { go, error, busy } = useAction(cancel);
  return (
    <>
      <Button variant="ghost" disabled={busy} onClick={() => void go({ loanId: loan._id })}>
        Cancel request
      </Button>
      <ErrorText>{error}</ErrorText>
    </>
  );
}
