"use client";

import { useState } from "react";
import { Loader2, MailCheck } from "lucide-react";
import { OUTCOME_LABEL, useMyQueries, useRespondToQuery, type InternQuery } from "@/features/timeoff/timeoff";
import { SubHeader } from "@/components/layout/ScreenHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { fieldClass } from "@/lib/ui";
import { cn } from "@/lib/utils";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" });

export function QueriesScreen() {
  const { data, isLoading, isError, refetch } = useMyQueries();
  const items = data ?? [];
  return (
    <div className="animate-fade-in">
      <SubHeader title="Queries" backHref="/profile" />
      <div className="space-y-3 px-5 pb-6 pt-1">
        {isLoading ? (
          <Skeleton className="h-[160px] rounded-2xl" />
        ) : isError ? (
          <Card className="px-6 py-8 text-center">
            <p className="font-medium">Couldn&apos;t load your queries</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => refetch()}>Try again</Button>
          </Card>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center py-14 text-center">
            <MailCheck className="h-8 w-8 text-muted-foreground" />
            <p className="mt-3 font-medium">No queries</p>
            <p className="mt-1 max-w-xs text-sm text-muted-foreground">If HR sends you a formal query, you&apos;ll reply to it here.</p>
          </div>
        ) : (
          items.map((q) => <QueryCard key={q._id} q={q} />)
        )}
      </div>
    </div>
  );
}

function QueryCard({ q }: { q: InternQuery }) {
  const respond = useRespondToQuery();
  const [text, setText] = useState("");
  const overdue = q.status === "OPEN" && Date.parse(q.dueAt) < Date.now();
  const [label, tone] =
    q.status === "OPEN" ? [overdue ? "Overdue" : "Reply needed", overdue ? "bg-danger-soft text-danger-foreground" : "bg-warning-soft text-warning-foreground"]
    : q.status === "ANSWERED" ? ["Sent to HR", "bg-info-soft text-info-foreground"]
    : [q.outcome ? OUTCOME_LABEL[q.outcome] : "Closed", "bg-muted text-muted-foreground"];

  return (
    <Card className="space-y-3 px-[18px] py-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold">{q.subject}</p>
          <p className="text-[13px] text-muted-foreground">From HR · {when(q.createdAt)}</p>
        </div>
        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", tone)}>{label}</span>
      </div>
      <p className="whitespace-pre-wrap text-[14px] leading-relaxed">{q.body}</p>

      {q.status === "OPEN" ? (
        <div className="space-y-2 border-t pt-3">
          <label htmlFor={`reply-${q._id}`} className="block text-[13px] font-medium">
            Your written reply <span className="font-normal text-muted-foreground">· by {when(q.dueAt)}</span>
          </label>
          <textarea
            id={`reply-${q._id}`}
            rows={5}
            value={text}
            maxLength={4000}
            onChange={(e) => setText(e.target.value)}
            placeholder="Explain what happened, honestly and in full."
            className={cn(fieldClass(), "h-auto py-3")}
          />
          <p className="text-[12px] text-muted-foreground">You can only reply once, so check it before sending.</p>
          <Button
            className="w-full"
            disabled={text.trim().length < 10 || respond.isPending}
            onClick={() => confirm("Send this reply to HR? You can't change it afterwards.") && respond.mutate({ id: q._id, text: text.trim() })}
          >
            {respond.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Send reply
          </Button>
        </div>
      ) : (
        q.response && (
          <div className="rounded-xl bg-muted px-3 py-2.5">
            <p className="text-[12px] text-muted-foreground">Your reply · {when(q.respondedAt!)}</p>
            <p className="mt-1 whitespace-pre-wrap text-[14px]">{q.response}</p>
          </div>
        )
      )}

      {q.status === "CLOSED" && (
        <p className="text-[13px]">
          <span className="font-medium">Outcome:</span> {q.outcome && OUTCOME_LABEL[q.outcome]}
          {q.cutAmount ? ` (₦${q.cutAmount.toLocaleString("en-NG")})` : ""}{q.outcomeNote ? `. ${q.outcomeNote}` : ""}
        </p>
      )}
    </Card>
  );
}
