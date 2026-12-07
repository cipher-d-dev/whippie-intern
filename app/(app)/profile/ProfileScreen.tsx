"use client";

import { internIdOf } from "@/features/interns/interns.api";
import { useState, useEffect } from "react";
import Link from "next/link";
import {
  Camera, ChevronRight, ScanFace, Chrome, Eye, EyeOff, KeyRound, Loader2, LogOut, Milestone, NotebookPen, Star,
  CalendarOff, MailWarning,
} from "lucide-react";
import { useSession, useLogout, useLinkPassword, useUnlinkGoogle, useUnlinkPassword } from "@/features/auth/auth.hooks";
import { useMyInternRecord } from "@/features/dashboard/dashboard.hooks";
import { useInternSummary } from "@/features/dashboard/dashboard.hooks";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiUpdateMyProfile, type UpdateProfilePayload } from "@/features/profile/profile.api";
import { apiGetAvatarUploadInfo, apiUpdateAvatar } from "@/features/profile/profile.api";
import { uploadToAppwrite } from "@/features/documents/documents.api";
import { SESSION_QUERY_KEY } from "@/features/auth/auth.hooks";
import { INTERN_ME_KEY } from "@/features/dashboard/dashboard.hooks";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { PersonAvatar } from "@/components/shared/PersonAvatar";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { ThemeToggle } from "@/components/shared/ThemeToggle";
import { fmtDate } from "@/lib/format";
import { useTypeLabel } from "@/features/settings/settings";
import { useMyFace } from "@/features/face/face";
import { useMyQueries } from "@/features/timeoff/timeoff";
import { useChangeRequest, useMyOnboarding } from "@/features/onboarding/onboarding";
import { subscribeToPush, unsubscribeFromPush, getPushPermissionState } from "@/lib/push";

export function ProfileScreen() {
  const logout  = useLogout();
  const { data: user,   isLoading: userLoading  } = useSession();
  const { data: intern, isLoading: internLoading } = useMyInternRecord();
  const { data: summary } = useInternSummary(internIdOf(intern));
  const typeLabel = useTypeLabel();
  const { data: face } = useMyFace();
  const openQueries = (useMyQueries().data ?? []).filter((q) => q.status === "OPEN").length;
  const faceSub = !face || face.status === "NONE" ? (face?.required ? "Needed before you check in" : "Confirms it's you at check-in")
    : face.status === "PENDING" ? "Waiting for HR" : face.status === "APPROVED" ? "Approved" : "HR asked for a new photo";

  const qc = useQueryClient();
  const updateProfile = useMutation({
    mutationFn: (payload: UpdateProfilePayload) => apiUpdateMyProfile(payload),
    onSuccess: (updated) => {
      // Keep the populated fields (department, supervisor) from the full record.
      qc.setQueryData(INTERN_ME_KEY, (prev: object | undefined) => (updated ? { ...prev, ...updated, department: (prev as { department?: unknown })?.department, supervisor: (prev as { supervisor?: unknown })?.supervisor } : prev));
      void qc.invalidateQueries({ queryKey: INTERN_ME_KEY });
      toast.success("Profile updated");
      setEditing(false);
    },
    // Show the real reason (e.g. which field was refused) instead of a generic message.
    onError: (err) => {
      const e = err as { message?: string; errors?: { field: string; message: string }[] };
      const field = e.errors?.[0];
      toast.error(field ? `${field.field}: ${field.message}` : e.message || "Couldn't save your details. Try again.");
    },
  });

  const { data: onboarding } = useMyOnboarding();
  const locked = new Set(onboarding?.locked ?? []);
  const [asking, setAsking] = useState(false);
  const [askText, setAskText] = useState("");
  const changeRequest = useChangeRequest(() => { setAsking(false); setAskText(""); });
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<UpdateProfilePayload>({});
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const handleAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file (PNG, JPG, WEBP).');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Avatar file size must be under 5MB.');
      return;
    }
    setUploadingAvatar(true);
    try {
      const info = await apiGetAvatarUploadInfo();
      await uploadToAppwrite(info, file);
      const avatarUrl = `${info.endpoint}/storage/buckets/${info.bucketId}/files/${info.fileId}/view?project=${info.projectId}`;
      await apiUpdateAvatar(avatarUrl);
      void qc.invalidateQueries({ queryKey: SESSION_QUERY_KEY });
      toast.success('Profile picture updated');
    } catch (err: unknown) {
      toast.error(err instanceof Error && err.message ? `Photo not saved: ${err.message}` : "Couldn't save your photo. Try again.");
    } finally {
      setUploadingAvatar(false);
      e.target.value = '';
    }
  };

  const isCorps = intern?.internshipType === "NYSC_IT";
  type TextField = { key: Exclude<keyof UpdateProfilePayload, "gender" | "guarantor">; label: string; type: string; auto: string };
  const FIELDS: TextField[] = [
    { key: "middleName", label: "Middle name", type: "text", auto: "additional-name" },
    { key: "phone", label: "Phone", type: "tel", auto: "tel" },
    { key: "address", label: "Address", type: "text", auto: "street-address" },
    { key: "institution", label: isCorps ? "Institution attended" : "Institution", type: "text", auto: "organization" },
    { key: "institutionLocation", label: "Institution location", type: "text", auto: "off" },
    { key: "course", label: "Course of study/discipline", type: "text", auto: "off" },
    { key: "level", label: "Qualification/level of study", type: "text", auto: "off" },
    ...(isCorps
      ? [
          { key: "stateCode", label: "NYSC state code", type: "text", auto: "off" },
          { key: "callUpNumber", label: "Call-up number", type: "text", auto: "off" },
        ] satisfies TextField[]
      : []),
  ];

  const startEditing = () => {
    const f: UpdateProfilePayload = { gender: intern?.gender };
    for (const { key } of FIELDS) (f as Record<string, string>)[key] = (intern?.[key] as string | undefined) ?? "";
    setForm(f);
    setEditing(true);
  };

  // Send only what changed. Blank fields are left out (the API won't store an empty value).
  const handleSave = () => {
    const payload: UpdateProfilePayload = {};
    for (const { key } of FIELDS) {
      const v = ((form as Record<string, string | undefined>)[key] ?? "").trim();
      if (v && v !== ((intern?.[key] as string | undefined) ?? "")) (payload as Record<string, string>)[key] = v;
    }
    if (form.gender && form.gender !== intern?.gender) payload.gender = form.gender;
    if (Object.keys(payload).length === 0) {
      setEditing(false);
      return;
    }
    updateProfile.mutate(payload);
  };

  if (userLoading || internLoading) return <ProfileSkeleton />;

  const fullName = `${user?.firstName ?? ""} ${user?.lastName ?? ""}`.trim();
  const dept = intern?.department;
  const roleLine = [
    typeLabel(intern?.internshipType),
    dept ? [dept.name, dept.subsidiary].filter(Boolean).join(", ") : null,
  ].filter(Boolean).join(" · ");
  const avg = summary?.evaluations.averageScores?.overall;

  return (
    <div className="flex flex-col gap-3.5 px-5 pb-6 pt-5 animate-fade-in">
      <header className="flex items-center gap-3.5">
        <label className="relative shrink-0 cursor-pointer" aria-label="Change profile photo">
          <PersonAvatar firstName={user?.firstName} lastName={user?.lastName} src={user?.avatarUrl} size="xl" />
          <span className="absolute -bottom-0.5 -right-0.5 flex h-7 w-7 items-center justify-center rounded-full border-2 border-background bg-card text-foreground shadow-sm">
            {uploadingAvatar ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
          </span>
          <input type="file" accept="image/*" className="sr-only" onChange={handleAvatarFile} disabled={uploadingAvatar} />
        </label>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[22px] font-semibold tracking-[-0.02em]">{fullName}</h1>
          <p className="truncate text-[13px] text-muted-foreground">{roleLine}</p>
        </div>
        <ThemeToggle />
      </header>

      {summary && (
        <dl className="grid grid-cols-3 gap-2.5">
          <MiniStat label="Days in" value={summary.attendance.accepted + summary.attendance.corrected} />
          <MiniStat label="Tasks done" value={summary.tasks.completed} />
          <MiniStat label="Avg score" value={avg ? avg.toFixed(1) : "—"} />
        </dl>
      )}

      <Card className="divide-y overflow-hidden">
        {[
          { label: "Timeline", sub: "Everything you've done on the programme", href: "/timeline", icon: Milestone },
          { label: "Face photo", sub: faceSub, href: "/face", icon: ScanFace },
          { label: "Time off", sub: "Ask HR for sick, exam or other time off", href: "/time-off", icon: CalendarOff },
          { label: "Queries", sub: openQueries ? `${openQueries} waiting for your reply` : "Formal queries from HR", href: "/queries", icon: MailWarning },
          { label: "Evaluations", sub: summary?.evaluations.count ? `${summary.evaluations.count} from your supervisor` : "Feedback from your supervisor", href: "/evaluations", icon: Star },
          { label: "Notes & to-dos", sub: "Private to this phone", href: "/notes", icon: NotebookPen },
        ].map(({ label, sub, href, icon: Icon }) => (
          <Link key={href} href={href} className="flex items-center gap-3 px-[18px] py-3.5 hover:bg-muted/50">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"><Icon className="h-[18px] w-[18px]" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium">{label}</span>
              <span className="block truncate text-[13px] text-muted-foreground">{sub}</span>
            </span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </Link>
        ))}
      </Card>

      {intern && (
        <InfoCard title="Placement">
          <InfoRow label="Department" value={dept ? [dept.name, dept.subsidiary].filter(Boolean).join(", ") : "Not assigned yet"} />
          <InfoRow label="Supervisor" value={intern.supervisor ? `${intern.supervisor.firstName} ${intern.supervisor.lastName}` : "Not assigned yet"} />
          <InfoRow label="Dates" value={intern.startDate ? `${fmtDate(intern.startDate, true)} – ${fmtDate(intern.endDate, true)}` : "Not set yet"} />
          <InfoRow label="Status" value={<StatusBadge status={intern.status} />} />
        </InfoCard>
      )}

      <InfoCard
        title="Personal details"
        action={
          editing ? (
            <button onClick={() => setEditing(false)} className="text-[13px] font-medium text-muted-foreground hover:text-foreground">Cancel</button>
          ) : (
            <button onClick={startEditing} className="text-[13px] font-medium text-primary hover:underline">Edit</button>
          )
        }
      >
        {editing ? (
          <div className="space-y-3 py-2">
            <div>
              <span id="f-gender-label" className="text-[13px] font-medium">Gender</span>
              <div role="radiogroup" aria-labelledby="f-gender-label" className="mt-1 grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
                {(["FEMALE", "MALE"] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    role="radio"
                    aria-checked={form.gender === g}
                    disabled={locked.has("gender")}
                    onClick={() => setForm((f) => ({ ...f, gender: g }))}
                    className={cn("h-10 rounded-lg text-sm font-medium", form.gender === g ? "bg-card shadow-sm" : "text-muted-foreground")}
                  >
                    {g === "FEMALE" ? "Female" : "Male"}
                  </button>
                ))}
              </div>
            </div>
            {FIELDS.map(({ key, label, type, auto }) => (
              <div key={key}>
                <label htmlFor={`f-${key}`} className="text-[13px] font-medium">
                  {label}{locked.has(key) && <span className="font-normal text-muted-foreground"> · checked by HR</span>}
                </label>
                <input
                  id={`f-${key}`}
                  type={type}
                  autoComplete={auto}
                  disabled={locked.has(key)}
                  value={(form as Record<string, string | undefined>)[key] ?? ""}
                  onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                  className="mt-1 h-11 w-full rounded-xl border border-input bg-card px-3.5 text-[15px] disabled:bg-muted disabled:text-muted-foreground"
                />
              </div>
            ))}
            {locked.size > 0 && (
              <p className="text-[12.5px] text-muted-foreground">
                Details HR has checked can only be changed by HR.{" "}
                <button type="button" onClick={() => setAsking(true)} className="font-medium text-primary">Ask HR to change something</button>
              </p>
            )}
            <Button className="w-full" onClick={handleSave} disabled={updateProfile.isPending}>
              {updateProfile.isPending && <Loader2 className="animate-spin" />} Save changes
            </Button>
          </div>
        ) : (
          <>
            <InfoRow label="Email" value={user?.email ?? "—"} />
            <InfoRow label="Gender" value={intern?.gender ? (intern.gender === "FEMALE" ? "Female" : "Male") : "Not added"} muted={!intern?.gender} />
            {FIELDS.map(({ key, label }) => {
              const v = intern?.[key] as string | undefined;
              return <InfoRow key={key} label={label} value={v || "Not added"} muted={!v} />;
            })}
            {onboarding?.values.dateOfBirth && <InfoRow label="Date of birth" value={new Date(onboarding.values.dateOfBirth).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })} />}
            {onboarding?.values.stateOfOrigin && <InfoRow label="State of origin" value={onboarding.values.stateOfOrigin} />}
            {onboarding?.values.preferredStation && <InfoRow label="Preferred station" value={onboarding.values.preferredStation} />}
            {onboarding?.values.nextOfKin?.name && <InfoRow label="Next of kin" value={`${onboarding.values.nextOfKin.name} (${onboarding.values.nextOfKin.relationship ?? ""}) · ${onboarding.values.nextOfKin.phone ?? ""}`} />}
            {onboarding?.status === "SUBMITTED" && <p className="py-2 text-[12.5px] text-muted-foreground">Your latest details are with HR for checking.</p>}
          </>
        )}
        {!editing && onboarding && onboarding.status !== "NOT_STARTED" && <GuarantorBlock saved={onboarding.values.guarantor} locked={locked.has("guarantor")} />}
        {asking && (
          <div className="space-y-2 border-t py-3">
            <label htmlFor="ask-hr" className="text-[13px] font-medium">What should HR change?</label>
            <textarea id="ask-hr" rows={3} value={askText} onChange={(e) => setAskText(e.target.value)} maxLength={500}
              placeholder="e.g. My date of birth should be 4 March 2001"
              className="w-full resize-none rounded-xl border border-input bg-card px-3.5 py-2.5 text-[15px]" />
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => setAsking(false)}>Cancel</Button>
              <Button onClick={() => changeRequest.mutate(askText.trim())} disabled={askText.trim().length < 5 || changeRequest.isPending}>Send to HR</Button>
            </div>
          </div>
        )}
      </InfoCard>

      <SignInMethodsCard authMethod={user?.authMethod ?? "PASSWORD"} />
      <PushNotificationsCard />

      <Button variant="outline" size="lg" className="w-full text-danger-foreground hover:bg-danger-soft" onClick={() => logout.mutate()} disabled={logout.isPending}>
        {logout.isPending ? <Loader2 className="animate-spin" /> : <LogOut />} Sign out
      </Button>

      <p className="pt-1 text-center font-mono text-[11px] text-muted-foreground">
        Version {process.env.NEXT_PUBLIC_BUILD} · Face check {face?.required ? "on" : "off"}
      </p>
    </div>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function InfoCard({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="pb-1">
        <CardTitle>{title}</CardTitle>
        {action}
      </CardHeader>
      <div className="px-[18px] pb-2">{children}</div>
    </Card>
  );
}

function InfoRow({ label, value, muted }: { label: string; value: React.ReactNode; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 border-t py-3 first:border-t-0">
      <span className="shrink-0 text-sm text-muted-foreground">{label}</span>
      <span className={cn("min-w-0 truncate text-right text-sm", muted ? "text-muted-foreground" : "font-medium")}>{value}</span>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-2xl bg-card px-3.5 py-3 dark:border">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-mono text-[22px] font-medium tabular">{value}</dd>
    </div>
  );
}

function SignInMethodsCard({ authMethod }: { authMethod: string }) {
  const linkPassword   = useLinkPassword();
  const unlinkGoogle   = useUnlinkGoogle();
  const unlinkPassword = useUnlinkPassword();

  const [showAddPassword, setShowAddPassword] = useState(false);
  const [newPw, setNewPw]                     = useState("");
  const [showNewPw, setShowNewPw]             = useState(false);

  const hasPassword = authMethod === "PASSWORD" || authMethod === "BOTH";
  const hasGoogle   = authMethod === "GOOGLE"   || authMethod === "BOTH";
  const canUnlink   = authMethod === "BOTH"; // you can only remove one when you have both

  const remove = (label: string, pending: boolean, onClick: () => void) => (
    <button onClick={onClick} disabled={pending} className="text-[13px] font-medium text-muted-foreground hover:text-danger-foreground">
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : `Remove`}
      <span className="sr-only"> {label}</span>
    </button>
  );

  return (
    <InfoCard title="Sign-in">
      <div className="flex items-center justify-between gap-3 py-3">
        <span className="flex items-center gap-3 text-sm"><KeyRound className="h-[18px] w-[18px] text-muted-foreground" /> Password</span>
        {hasPassword ? (
          <span className="flex items-center gap-3">
            <Badge variant="success">On</Badge>
            {canUnlink && remove("password", unlinkPassword.isPending, () => unlinkPassword.mutate())}
          </span>
        ) : (
          <button onClick={() => setShowAddPassword((v) => !v)} className="text-[13px] font-medium text-primary hover:underline">
            Add password
          </button>
        )}
      </div>

      {showAddPassword && (
        <div className="space-y-2.5 pb-3">
          <label htmlFor="new-pw" className="text-[13px] font-medium">New password</label>
          <div className="relative">
            <input
              id="new-pw"
              type={showNewPw ? "text" : "password"}
              autoComplete="new-password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              className="h-11 w-full rounded-xl border border-input bg-card px-3.5 pr-11 text-[15px]"
            />
            <button
              type="button"
              onClick={() => setShowNewPw((v) => !v)}
              aria-label={showNewPw ? "Hide password" : "Show password"}
              className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center text-muted-foreground"
            >
              {showNewPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          <p className="text-xs text-muted-foreground">At least 8 characters, including a number.</p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setShowAddPassword(false)}>Cancel</Button>
            <Button
              className="flex-1"
              disabled={linkPassword.isPending || newPw.length < 8}
              onClick={() => linkPassword.mutate(newPw, { onSuccess: () => { setShowAddPassword(false); setNewPw(""); } })}
            >
              {linkPassword.isPending && <Loader2 className="animate-spin" />} Set password
            </Button>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 border-t py-3">
        <span className="flex items-center gap-3 text-sm"><Chrome className="h-[18px] w-[18px] text-muted-foreground" /> Google</span>
        {hasGoogle ? (
          <span className="flex items-center gap-3">
            <Badge variant="success">On</Badge>
            {canUnlink && remove("Google", unlinkGoogle.isPending, () => unlinkGoogle.mutate())}
          </span>
        ) : (
          <a
            href={`${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000"}/api/v1/auth/google`}
            className="text-[13px] font-medium text-primary hover:underline"
          >
            Connect Google
          </a>
        )}
      </div>
    </InfoCard>
  );
}

function PushNotificationsCard() {
  const [permission, setPermission] = useState<"granted" | "denied" | "prompt" | "unsupported" | "loading">("loading");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getPushPermissionState().then(setPermission);
  }, []);

  const handleEnable = async () => {
    setBusy(true);
    const result = await subscribeToPush();
    setBusy(false);
    if (result === "subscribed" || result === "already_subscribed") {
      setPermission("granted");
      toast.success("Notifications are on");
    } else if (result === "denied") {
      setPermission("denied");
      toast.error("Notifications are blocked. Allow them in your browser settings.");
    }
  };

  const handleDisable = async () => {
    setBusy(true);
    await unsubscribeFromPush();
    setBusy(false);
    setPermission("prompt");
    toast.success("Notifications are off");
  };

  if (permission === "unsupported") return null;

  return (
    <InfoCard title="Notifications">
      <div className="flex items-center justify-between gap-3 py-3">
        <div className="min-w-0">
          <p className="text-sm">Push notifications</p>
          <p className="text-[13px] text-muted-foreground">
            {permission === "granted" && "On. You'll hear about feedback even when the app is closed."}
            {permission === "denied" && "Blocked. Change this in your browser settings."}
            {permission === "prompt" && "Hear about new tasks and feedback right away."}
            {permission === "loading" && "Checking…"}
          </p>
        </div>
        {permission === "granted" && (
          <Button size="sm" variant="outline" className="shrink-0" onClick={handleDisable} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : "Turn off"}
          </Button>
        )}
        {permission === "prompt" && (
          <Button size="sm" className="shrink-0" onClick={handleEnable} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : "Turn on"}
          </Button>
        )}
      </div>
    </InfoCard>
  );
}

function ProfileSkeleton() {
  return (
    <div className="space-y-3.5 px-5 pt-5">
      <div className="flex items-center gap-3.5">
        <Skeleton className="h-16 w-16 rounded-full" />
        <div className="flex-1 space-y-2"><Skeleton className="h-6 w-40" /><Skeleton className="h-4 w-52" /></div>
      </div>
      <Skeleton className="h-[72px] rounded-2xl" />
      <Skeleton className="h-48 rounded-2xl" />
    </div>
  );
}

/** Guarantor (name, phone, NIN, address). Optional; HR only sees it. Locked once HR has checked it. */
function GuarantorBlock({ saved, locked }: { saved?: { name?: string; phone?: string; nin?: string; address?: string }; locked: boolean }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [g, setG] = useState({ name: saved?.name ?? "", phone: saved?.phone ?? "", nin: saved?.nin ?? "", address: saved?.address ?? "" });
  const save = useMutation({
    mutationFn: () => apiUpdateMyProfile({ guarantor: Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v)) }),
    onSuccess: () => {
      toast.success("Guarantor saved");
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ["onboarding", "me"] });
    },
    onError: (err) => toast.error((err as Error).message || "Couldn't save. Try again."),
  });
  const ninOk = !g.nin || /^\d{11}$/.test(g.nin);
  if (!open) {
    return (
      <div className="flex items-center justify-between gap-3 border-t py-3">
        <div className="min-w-0">
          <p className="text-[13px] text-muted-foreground">Guarantor</p>
          <p className="truncate text-[15px]">{saved?.name ? `${saved.name}${saved.nin ? ` · NIN ${saved.nin}` : ""}` : <span className="text-muted-foreground">Not added</span>}</p>
        </div>
        {!locked && <button type="button" onClick={() => setOpen(true)} className="shrink-0 text-[13px] font-medium text-primary">{saved?.name ? "Change" : "Add"}</button>}
      </div>
    );
  }
  return (
    <div className="space-y-2.5 border-t py-3">
      <p className="text-[13px] font-medium">Guarantor</p>
      {(["name", "phone", "nin", "address"] as const).map((k) => (
        <div key={k}>
          <label htmlFor={`pg-${k}`} className="text-[13px] text-muted-foreground">{{ name: "Full name", phone: "Phone", nin: "NIN (11 digits)", address: "Address" }[k]}</label>
          <input id={`pg-${k}`} value={g[k]} inputMode={k === "nin" ? "numeric" : k === "phone" ? "tel" : undefined} maxLength={k === "nin" ? 11 : undefined}
            onChange={(e) => setG({ ...g, [k]: k === "nin" ? e.target.value.replace(/\D/g, "") : e.target.value })}
            className="mt-1 h-11 w-full rounded-xl border border-input bg-card px-3.5 text-[15px]" />
        </div>
      ))}
      {!ninOk && <p className="text-[13px] text-danger-foreground">A NIN is 11 digits.</p>}
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
        <Button onClick={() => save.mutate()} disabled={!ninOk || !g.name.trim() || save.isPending}>Save</Button>
      </div>
    </div>
  );
}
