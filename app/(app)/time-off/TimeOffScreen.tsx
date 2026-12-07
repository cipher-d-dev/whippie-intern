"use client";

import { useRef, useState } from "react";
import { CalendarOff, Loader2, Paperclip, Plus, X } from "lucide-react";
import { toast } from "sonner";
import {
  TIME_OFF_LABEL, timeOffDocPath, useAskForTimeOff, useCancelTimeOff, useMyTimeOff, weekdays,
  type TimeOff, type TimeOffType,
} from "@/features/timeoff/timeoff";
import { apiGetBlob, uploadChatFile } from "@/features/chat/api";
import { ApiError } from "@/lib/api/client";
import { SubHeader } from "@/components/layout/ScreenHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { errorClass, fieldClass, labelClass } from "@/lib/ui";
import { cn } from "@/lib/utils";

const PILL: Record<TimeOff["status"], [string, string]> = {
  PENDING: ["Waiting for HR", "bg-warning-soft text-warning-foreground"],
  APPROVED: ["Approved", "bg-success-soft text-success-foreground"],
  REJECTED: ["Not approved", "bg-danger-soft text-danger-foreground"],
  CANCELLED: ["Cancelled", "bg-muted text-muted-foreground"],
};

const fmt = (iso: string, year = true) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });
const span = (t: { startDate: string; endDate: string }) =>
  t.startDate.slice(0, 10) === t.endDate.slice(0, 10) ? fmt(t.startDate) : `${fmt(t.startDate, false)} – ${fmt(t.endDate)}`;
const today = () => new Date(Date.now() + 60 * 60_000).toISOString().slice(0, 10);

export function TimeOffScreen() {
  const { data, isLoading, isError, refetch } = useMyTimeOff();
  const cancel = useCancelTimeOff();
  const [asking, setAsking] = useState(false);
  const items = data ?? [];

  return (
    <div className="animate-fade-in">
      <SubHeader title="Time off" backHref="/profile" />
      <div className="space-y-3 px-5 pb-6 pt-1">
        {asking ? (
          <AskForm onDone={() => setAsking(false)} />
        ) : (
          <>
            <Card className="space-y-3 px-[18px] py-4">
              <p className="text-[14px] text-muted-foreground">
                Sick, exam, maternity, marriage, compassionate or bereavement time off needs HR&apos;s approval. Ask before you go if you can.
                Days away without approval can lead to a query and losing part of your allowance.
              </p>
              <Button className="w-full" onClick={() => setAsking(true)}><Plus className="h-4 w-4" /> Ask for time off</Button>
            </Card>

            {isLoading ? (
              [0, 1].map((i) => <Skeleton key={i} className="h-[96px] rounded-2xl" />)
            ) : isError ? (
              <Card className="px-6 py-8 text-center">
                <p className="font-medium">Couldn&apos;t load your time off</p>
                <Button variant="outline" size="sm" className="mt-3" onClick={() => refetch()}>Try again</Button>
              </Card>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center py-10 text-center">
                <CalendarOff className="h-7 w-7 text-muted-foreground" />
                <p className="mt-3 text-sm text-muted-foreground">No time off yet.</p>
              </div>
            ) : (
              items.map((t) => {
                const n = weekdays(t.startDate, t.endDate);
                const [label, tone] = PILL[t.status];
                return (
                  <Card key={t._id} className="space-y-2 px-[18px] py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[15px] font-semibold">{TIME_OFF_LABEL[t.type]}</p>
                        <p className="text-[13px] text-muted-foreground">{span(t)} · {n} working day{n === 1 ? "" : "s"}</p>
                      </div>
                      <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", tone)}>{label}</span>
                    </div>
                    <p className="whitespace-pre-wrap text-[14px]">{t.reason}</p>
                    {t.attachment && <div><DocLink id={t._id} name={t.attachment.name} /></div>}
                    {t.decisionNote && t.status !== "PENDING" && t.decisionNote !== "Recorded by HR" && (
                      <p className="rounded-lg bg-muted px-3 py-2 text-[13px]"><span className="font-medium">HR:</span> {t.decisionNote}</p>
                    )}
                    {t.status === "PENDING" && (
                      <div><Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" disabled={cancel.isPending} onClick={() => confirm("Cancel this request?") && cancel.mutate(t._id)}>
                        Cancel request
                      </Button></div>
                    )}
                  </Card>
                );
              })
            )}
          </>
        )}
      </div>
    </div>
  );
}

function DocLink({ id, name }: { id: string; name: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          window.open(URL.createObjectURL(await apiGetBlob(timeOffDocPath(id))), "_blank");
        } catch {
          toast.error("Couldn't open the document.");
        } finally {
          setBusy(false);
        }
      }}
      className="inline-flex items-center gap-1.5 text-[13px] font-medium text-primary"
    >
      <Paperclip className="h-3.5 w-3.5" /> {name}
    </button>
  );
}

function AskForm({ onDone }: { onDone: () => void }) {
  const ask = useAskForTimeOff();
  const [type, setType] = useState<TimeOffType | null>(null);
  const [startDate, setStart] = useState("");
  const [endDate, setEnd] = useState("");
  const [reason, setReason] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [tried, setTried] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const days = startDate && endDate && endDate >= startDate ? weekdays(startDate, endDate) : 0;
  const errors = {
    type: !type && "Choose a type",
    startDate: !startDate && "Choose the first day",
    endDate: (!endDate && "Choose the last day") || (endDate < startDate && "The last day is before the first") || (startDate && days === 0 && "Those are all weekend days"),
    reason: reason.trim().length < 3 && "Say briefly why",
  };
  const valid = !Object.values(errors).some(Boolean);

  const submit = async () => {
    setTried(true);
    if (!valid || !type) return;
    let uploadId: string | undefined;
    if (file) {
      if (file.size > 8 * 1024 * 1024) return toast.error("The document can be up to 8 MB.");
      setUploading(true);
      try {
        uploadId = (await uploadChatFile(file, file.name)).id;
      } catch (e) {
        setUploading(false);
        return toast.error(e instanceof ApiError ? e.message : "Couldn't upload the document. Try again.");
      }
      setUploading(false);
    }
    ask.mutate({ type, startDate, endDate, reason: reason.trim(), uploadId }, { onSuccess: onDone });
  };
  const busy = uploading || ask.isPending;

  return (
    <Card className="space-y-5 px-[18px] py-5">
      <div className="flex items-center justify-between">
        <h2 className="text-[17px] font-semibold">Ask for time off</h2>
        <button onClick={onDone} aria-label="Close" className="-mr-2 rounded-full p-2 text-muted-foreground"><X className="h-5 w-5" /></button>
      </div>

      <fieldset className="space-y-2">
        <legend className={labelClass}>Type</legend>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(TIME_OFF_LABEL) as TimeOffType[]).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={type === k}
              onClick={() => setType(k)}
              className={cn("h-10 rounded-full border px-4 text-[14px] font-medium", type === k ? "border-foreground bg-foreground text-background" : "border-input")}
            >
              {TIME_OFF_LABEL[k]}
            </button>
          ))}
        </div>
        {tried && errors.type && <p className={errorClass}>{errors.type}</p>}
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label htmlFor="to-from" className={labelClass}>First day off</label>
          <input id="to-from" type="date" value={startDate} onChange={(e) => { setStart(e.target.value); if (!endDate || endDate < e.target.value) setEnd(e.target.value); }} className={fieldClass(tried && !!errors.startDate)} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="to-to" className={labelClass}>Last day off</label>
          <input id="to-to" type="date" min={startDate} value={endDate} onChange={(e) => setEnd(e.target.value)} className={fieldClass(tried && !!errors.endDate)} />
        </div>
      </div>
      {tried && (errors.startDate || errors.endDate) && <p className={cn(errorClass, "-mt-3")}>{errors.startDate || errors.endDate}</p>}
      {days > 0 && <p className="-mt-3 text-[13px] text-muted-foreground">{days} working day{days === 1 ? "" : "s"}{startDate < today() ? " (some already passed: that's fine if you were away)" : ""}</p>}

      <div className="space-y-1.5">
        <label htmlFor="to-reason" className={labelClass}>Reason</label>
        <textarea
          id="to-reason"
          rows={3}
          value={reason}
          maxLength={1000}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Malaria. The doctor asked me to rest for three days."
          className={cn(fieldClass(tried && !!errors.reason), "h-auto py-3")}
        />
        {tried && errors.reason && <p className={errorClass}>{errors.reason}</p>}
      </div>

      <div className="space-y-1.5">
        <p className={labelClass}>Document <span className="font-normal text-muted-foreground">(optional)</span></p>
        <p className="text-[13px] text-muted-foreground">A medical report, exam timetable or NYSC approval letter helps HR decide. Photo or PDF.</p>
        <input ref={fileInput} type="file" accept="image/*,application/pdf" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        {file ? (
          <div className="flex items-center gap-2 rounded-xl border px-3 py-2.5 text-[14px]">
            <Paperclip className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{file.name}</span>
            <button onClick={() => { setFile(null); if (fileInput.current) fileInput.current.value = ""; }} aria-label="Remove document" className="text-muted-foreground"><X className="h-4 w-4" /></button>
          </div>
        ) : (
          <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()}><Paperclip className="h-4 w-4" /> Attach</Button>
        )}
      </div>

      <Button className="w-full" onClick={submit} disabled={busy}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" />} {uploading ? "Uploading…" : "Send to HR"}
      </Button>
    </Card>
  );
}
