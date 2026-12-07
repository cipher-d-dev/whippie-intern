"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft, Clock, Loader2, Lock, LogOut, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useLogout } from "@/features/auth/auth.hooks";
import { useSettings, useTypeLabel } from "@/features/settings/settings";
import { NIGERIAN_STATES, useMyOnboarding, useSubmitOnboarding, type OnboardingValues } from "@/features/onboarding/onboarding";
import { errorClass, fieldClass, labelClass } from "@/lib/ui";
import { cn } from "@/lib/utils";

type Form = Required<Omit<OnboardingValues, "nextOfKin" | "gender" | "internshipType">> & {
  gender: "" | "MALE" | "FEMALE";
  internshipType: "" | "INTERNSHIP" | "NYSC_IT";
  nextOfKin: { name: string; relationship: string; phone: string };
  guarantor: { name: string; phone: string; nin: string; address: string };
};

const STEPS = ["About you", "Your programme", "Next of kin & guarantor", "Check and send"] as const;
const RELATIONSHIPS = ["Father", "Mother", "Brother", "Sister", "Spouse", "Uncle", "Aunt", "Guardian"];
const PHONE = /^\+?[\d\s-]{10,16}$/;

const day = (v?: string) => (v ? v.slice(0, 10) : "");
const blank = (v: string) => !v.trim();

function toForm(v: OnboardingValues): Form {
  return {
    firstName: v.firstName ?? "", middleName: v.middleName ?? "", lastName: v.lastName ?? "",
    gender: v.gender ?? "", dateOfBirth: day(v.dateOfBirth), stateOfOrigin: v.stateOfOrigin ?? "",
    phone: v.phone ?? "", address: v.address ?? "", internshipType: v.internshipType ?? "",
    institution: v.institution ?? "", institutionLocation: v.institutionLocation ?? "", course: v.course ?? "", level: v.level ?? "",
    stateCode: v.stateCode ?? "", callUpNumber: v.callUpNumber ?? "",
    startDate: day(v.startDate), endDate: day(v.endDate), preferredStation: v.preferredStation ?? "",
    nextOfKin: { name: v.nextOfKin?.name ?? "", relationship: v.nextOfKin?.relationship ?? "", phone: v.nextOfKin?.phone ?? "" },
    guarantor: { name: v.guarantor?.name ?? "", phone: v.guarantor?.phone ?? "", nin: v.guarantor?.nin ?? "", address: v.guarantor?.address ?? "" },
  };
}

/** Problems with one step, keyed by field. */
function check(step: number, f: Form): Record<string, string> {
  const e: Record<string, string> = {};
  const need = (k: keyof Form, msg = "Required") => { if (blank(String(f[k] ?? ""))) e[k] = msg; };
  if (step === 0) {
    need("firstName"); need("lastName");
    if (!f.gender) e.gender = "Choose one";
    if (!f.dateOfBirth) e.dateOfBirth = "Required";
    else {
      const age = (Date.now() - new Date(f.dateOfBirth).getTime()) / (365.25 * 86_400_000);
      if (age < 14 || age > 60) e.dateOfBirth = "Check your date of birth";
    }
    need("stateOfOrigin", "Choose your state");
    if (!PHONE.test(f.phone.trim())) e.phone = "Enter a phone number like 0803 123 4567";
    need("address");
  }
  if (step === 1) {
    if (!f.internshipType) e.internshipType = "Choose one";
    if (f.internshipType === "INTERNSHIP") { need("institution"); need("course"); }
    if (f.internshipType === "NYSC_IT") need("stateCode");
    need("startDate"); need("endDate");
    if (f.startDate && f.endDate && f.endDate <= f.startDate) e.endDate = "Must be after the start date";
    need("preferredStation", "Choose a station");
  }
  if (step === 2) {
    if (blank(f.nextOfKin.name)) e["nextOfKin.name"] = "Required";
    if (blank(f.nextOfKin.relationship)) e["nextOfKin.relationship"] = "Required";
    if (!PHONE.test(f.nextOfKin.phone.trim())) e["nextOfKin.phone"] = "Enter a phone number like 0803 123 4567";
    // Guarantor is optional, but what's typed must be valid
    if (f.guarantor.nin.trim() && !/^\d{11}$/.test(f.guarantor.nin.trim())) e["guarantor.nin"] = "A NIN is 11 digits";
    if (f.guarantor.phone.trim() && !PHONE.test(f.guarantor.phone.trim())) e["guarantor.phone"] = "Enter a phone number like 0803 123 4567";
  }
  return e;
}

const STEP_OF: Record<string, number> = {
  firstName: 0, lastName: 0, gender: 0, dateOfBirth: 0, stateOfOrigin: 0, phone: 0, address: 0,
  internshipType: 1, institution: 1, course: 1, stateCode: 1, startDate: 1, endDate: 1, preferredStation: 1,
  "nextOfKin.name": 2, "nextOfKin.relationship": 2, "nextOfKin.phone": 2, "guarantor.nin": 2, "guarantor.phone": 2,
};

/**
 * The intern's own onboarding form. New interns fill it in to create their
 * record; existing interns are held here until missing details are added.
 */
export function OnboardingScreen() {
  const router = useRouter();
  const { data, isLoading, isError, refetch } = useMyOnboarding();
  const [form, setForm] = useState<Form | null>(null);
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);
  const submit = useSubmitOnboarding((r) => { if (r.gate === "NONE") router.replace("/home"); });
  const logout = useLogout();

  useEffect(() => {
    if (!data || form) return;
    setForm(toForm(data.values));
    // Start where something is missing
    const first = data.missing.map((m) => STEP_OF[m]).filter((s) => s !== undefined).sort()[0];
    setStep(first ?? 0);
  }, [data, form]);

  const locked = useMemo(() => new Set(data?.locked ?? []), [data]);
  const done = data?.gate === "NONE";
  useEffect(() => { if (done) router.replace("/home"); }, [done, router]);

  if (isLoading || (!form && !isError)) {
    return <div className="space-y-3 px-5 pt-10"><Skeleton className="h-10 w-2/3" /><Skeleton className="h-72 rounded-2xl" /></div>;
  }
  if (isError || !data || !form) {
    return (
      <div className="px-5 pt-16 text-center">
        <p className="font-medium">Couldn&apos;t load your details</p>
        <Button variant="outline" className="mt-3" onClick={() => refetch()}>Try again</Button>
      </div>
    );
  }

  if (data.gate === "WAITING") return <Waiting onRefresh={() => refetch()} onLogout={() => logout.mutate()} />;
  if (done) return null;

  const isNew = data.status === "NOT_STARTED";
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm({ ...form, [k]: v });
  const setKin = (k: keyof Form["nextOfKin"], v: string) => setForm({ ...form, nextOfKin: { ...form.nextOfKin, [k]: v } });

  const next = () => {
    const e = check(step, form);
    setErrors(e);
    if (Object.keys(e).length) return;
    setStep(step + 1);
    window.scrollTo({ top: 0 });
  };
  const send = () => {
    for (let s = 0; s < 3; s++) {
      const e = check(s, form);
      if (Object.keys(e).length) { setErrors(e); setStep(s); return; }
    }
    const { gender, internshipType, guarantor, ...rest } = form;
    const body = Object.fromEntries(Object.entries(rest).filter(([, v]) => typeof v !== "string" || v.trim() !== "")) as unknown as OnboardingValues;
    const g = Object.fromEntries(Object.entries(guarantor).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
    if (Object.keys(g).length) body.guarantor = g;
    submit.mutate({ ...body, gender: gender as "MALE" | "FEMALE", internshipType: internshipType as "INTERNSHIP" | "NYSC_IT", confirm: true });
  };

  return (
    <div className="animate-fade-in px-5 pb-10 pt-6">
      <header className="mb-5">
        <p className="text-[13px] font-medium text-primary">Step {step + 1} of {STEPS.length}</p>
        <h1 className="mt-1 text-[26px] font-semibold leading-tight tracking-[-0.02em]">{isNew ? "Welcome! Tell us about yourself" : "Please complete your details"}</h1>
        <p className="mt-1.5 text-[15px] text-muted-foreground">
          {isNew
            ? "HR needs these details to set up your internship. It takes about three minutes."
            : "HR now asks every intern for a few more details. You can use the app as soon as you've sent them."}
        </p>
        <div className="mt-4 flex gap-1.5" aria-hidden>
          {STEPS.map((_, i) => <span key={i} className={cn("h-1.5 flex-1 rounded-full", i <= step ? "bg-primary" : "bg-muted")} />)}
        </div>
      </header>

      {data.status === "CHANGES_REQUESTED" && data.note && (
        <div className="mb-4 rounded-2xl border border-warning/30 bg-warning-soft p-4 text-[14px] text-warning-foreground">
          <p className="font-semibold">HR asked you to change something</p>
          <p className="mt-0.5">&ldquo;{data.note}&rdquo;</p>
        </div>
      )}

      <Card className="space-y-4 p-[18px]">
        <h2 className="text-lg font-semibold">{STEPS[step]}</h2>

        {step === 0 && (
          <>
            <Text label="First name" k="firstName" form={form} set={set} errors={errors} locked={locked} auto="given-name" />
            <Text label="Middle name" k="middleName" form={form} set={set} errors={errors} locked={locked} auto="additional-name" optional />
            <Text label="Last name (surname)" k="lastName" form={form} set={set} errors={errors} locked={locked} auto="family-name" />
            <Choice label="Sex" value={form.gender} onChange={(v) => set("gender", v as Form["gender"])} error={errors.gender} disabled={locked.has("gender")}
              options={[["MALE", "Male"], ["FEMALE", "Female"]]} />
            <Text label="Date of birth" k="dateOfBirth" type="date" form={form} set={set} errors={errors} locked={locked} auto="bday" max={new Date().toISOString().slice(0, 10)} />
            <Field label="State of origin" error={errors.stateOfOrigin} lockedNow={locked.has("stateOfOrigin")}>
              <select id="stateOfOrigin" value={form.stateOfOrigin} disabled={locked.has("stateOfOrigin")} onChange={(e) => set("stateOfOrigin", e.target.value)} className={fieldClass(!!errors.stateOfOrigin)}>
                <option value="">Choose your state</option>
                {NIGERIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Field>
            <Text label="Phone number" k="phone" type="tel" form={form} set={set} errors={errors} locked={locked} auto="tel" placeholder="0803 123 4567" />
            <Text label="Home address" k="address" form={form} set={set} errors={errors} locked={locked} auto="street-address" />
          </>
        )}

        {step === 1 && <ProgrammeStep form={form} set={set} errors={errors} locked={locked} />}

        {step === 2 && (
          <>
            <p className="text-[14px] text-muted-foreground">Who should we contact in an emergency?</p>
            <Field label="Full name" error={errors["nextOfKin.name"]} lockedNow={locked.has("nextOfKin")}>
              <input id="kin-name" value={form.nextOfKin.name} disabled={locked.has("nextOfKin")} onChange={(e) => setKin("name", e.target.value)} className={fieldClass(!!errors["nextOfKin.name"])} autoComplete="off" />
            </Field>
            <Field label="Relationship to you" error={errors["nextOfKin.relationship"]} lockedNow={locked.has("nextOfKin")}>
              <div className="flex flex-wrap gap-2">
                {RELATIONSHIPS.map((r) => (
                  <button key={r} type="button" disabled={locked.has("nextOfKin")} onClick={() => setKin("relationship", r)} aria-pressed={form.nextOfKin.relationship === r}
                    className={cn("press rounded-full border px-3.5 py-2 text-[14px]", form.nextOfKin.relationship === r ? "border-primary bg-primary/10 text-primary" : "bg-card")}>
                    {r}
                  </button>
                ))}
              </div>
              <input aria-label="Other relationship" placeholder="Or type it" value={RELATIONSHIPS.includes(form.nextOfKin.relationship) ? "" : form.nextOfKin.relationship}
                disabled={locked.has("nextOfKin")} onChange={(e) => setKin("relationship", e.target.value)} className={cn(fieldClass(false), "mt-2")} />
            </Field>
            <Field label="Their phone number" error={errors["nextOfKin.phone"]} lockedNow={locked.has("nextOfKin")}>
              <input id="kin-phone" type="tel" inputMode="tel" value={form.nextOfKin.phone} disabled={locked.has("nextOfKin")} onChange={(e) => setKin("phone", e.target.value)} className={fieldClass(!!errors["nextOfKin.phone"])} placeholder="0803 123 4567" />
            </Field>

            <div className="border-t pt-4">
              <h3 className="text-[16px] font-semibold">Guarantor <span className="text-[13px] font-normal text-muted-foreground">(if you have one)</span></h3>
              <p className="mt-0.5 text-[13px] text-muted-foreground">The person who stood as guarantor for your placement. HR may ask for this later if you leave it out.</p>
            </div>
            {(["name", "phone", "nin", "address"] as const).map((k) => (
              <Field key={k} label={{ name: "Full name", phone: "Phone number", nin: "NIN (National Identification Number)", address: "Address" }[k]} error={errors[`guarantor.${k}`]} lockedNow={locked.has("guarantor")} htmlFor={`g-${k}`} optional>
                <input
                  id={`g-${k}`}
                  type={k === "phone" ? "tel" : "text"}
                  inputMode={k === "nin" ? "numeric" : k === "phone" ? "tel" : undefined}
                  maxLength={k === "nin" ? 11 : undefined}
                  value={form.guarantor[k]}
                  disabled={locked.has("guarantor")}
                  onChange={(e) => setForm({ ...form, guarantor: { ...form.guarantor, [k]: k === "nin" ? e.target.value.replace(/\D/g, "") : e.target.value } })}
                  className={fieldClass(!!errors[`guarantor.${k}`])}
                  placeholder={k === "nin" ? "11 digits" : k === "phone" ? "0803 123 4567" : undefined}
                />
              </Field>
            ))}
          </>
        )}

        {step === 3 && <Review form={form} goTo={setStep} confirm={confirm} setConfirm={setConfirm} />}
      </Card>

      <p className="mt-3 flex items-center gap-1.5 px-1 text-[12.5px] text-muted-foreground">
        <ShieldCheck className="h-4 w-4 shrink-0" /> Only HR sees your date of birth, address, next of kin and guarantor. Supervisors and other interns don&apos;t.
      </p>

      <div className="mt-5 flex gap-2.5">
        {step > 0 && (
          <Button variant="outline" className="flex-1" onClick={() => { setErrors({}); setStep(step - 1); }}>
            <ChevronLeft /> Back
          </Button>
        )}
        {step < 3 ? (
          <Button className="flex-1" onClick={next}>Continue</Button>
        ) : (
          <Button className="flex-1" onClick={send} disabled={!confirm || submit.isPending}>
            {submit.isPending ? <Loader2 className="animate-spin" /> : <Check />} Send to HR
          </Button>
        )}
      </div>
      {isNew && (
        <button type="button" onClick={() => logout.mutate()} className="mx-auto mt-6 flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground">
          <LogOut className="h-4 w-4" /> Sign out
        </button>
      )}
    </div>
  );
}

// ─── Pieces ──────────────────────────────────────────────────────────────────

function Field({ label, error, optional, lockedNow, htmlFor, children }: { label: string; error?: string; optional?: boolean; lockedNow?: boolean; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className={cn(labelClass, "flex items-center gap-1.5")}>
        {label}
        {optional && <span className="font-normal text-muted-foreground">(optional)</span>}
        {lockedNow && <span className="flex items-center gap-1 font-normal text-muted-foreground"><Lock className="h-3 w-3" /> checked by HR</span>}
      </label>
      {children}
      {error && <p className={errorClass} role="alert">{error}</p>}
    </div>
  );
}

function Text({ label, k, form, set, errors, locked, type = "text", auto, optional, placeholder, max }: {
  label: string; k: keyof Form; form: Form; set: <K extends keyof Form>(k: K, v: Form[K]) => void; errors: Record<string, string>; locked: Set<string>;
  type?: string; auto?: string; optional?: boolean; placeholder?: string; max?: string;
}) {
  const isLocked = locked.has(k);
  return (
    <Field label={label} error={errors[k]} optional={optional} lockedNow={isLocked} htmlFor={`f-${k}`}>
      <input
        id={`f-${k}`}
        type={type}
        inputMode={type === "tel" ? "tel" : undefined}
        value={String(form[k] ?? "")}
        onChange={(e) => set(k, e.target.value as Form[typeof k])}
        disabled={isLocked}
        autoComplete={auto}
        placeholder={placeholder}
        max={max}
        className={cn(fieldClass(!!errors[k]), isLocked && "bg-muted text-muted-foreground")}
      />
    </Field>
  );
}

function Choice({ label, value, onChange, options, error, disabled }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][]; error?: string; disabled?: boolean }) {
  return (
    <Field label={label} error={error} lockedNow={disabled}>
      <div role="radiogroup" aria-label={label} className="grid grid-cols-2 gap-2">
        {options.map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} disabled={disabled} onClick={() => onChange(v)}
            className={cn("press h-12 rounded-xl border text-[15px] font-medium", value === v ? "border-primary bg-primary/10 text-primary" : "bg-card", disabled && "opacity-70")}>
            {l}
          </button>
        ))}
      </div>
    </Field>
  );
}

function ProgrammeStep({ form, set, errors, locked }: { form: Form; set: <K extends keyof Form>(k: K, v: Form[K]) => void; errors: Record<string, string>; locked: Set<string> }) {
  const typeLabel = useTypeLabel();
  const { stations } = useSettings();
  const corps = form.internshipType === "NYSC_IT";
  return (
    <>
      <Choice label="You are a…" value={form.internshipType} onChange={(v) => set("internshipType", v as Form["internshipType"])} error={errors.internshipType} disabled={locked.has("internshipType")}
        options={[["NYSC_IT", typeLabel("NYSC_IT")], ["INTERNSHIP", `${typeLabel("INTERNSHIP")} (SIWES/IT)`]]} />
      <Text label={corps ? "Institution attended" : "Institution"} k="institution" form={form} set={set} errors={errors} locked={locked} auto="organization" optional={corps} placeholder="e.g. Moshood Abiola Polytechnic" />
      <Text label="Institution location" k="institutionLocation" form={form} set={set} errors={errors} locked={locked} optional placeholder="e.g. Abeokuta, Ogun State" />
      <Text label="Course of study/discipline" k="course" form={form} set={set} errors={errors} locked={locked} optional={corps} placeholder="e.g. Mass Communication" />
      <Text label="Qualification/level of study" k="level" form={form} set={set} errors={errors} locked={locked} optional placeholder="e.g. HND, ND 2, B.Sc" />
      {corps && (
        <>
          <Text label="NYSC state code" k="stateCode" form={form} set={set} errors={errors} locked={locked} placeholder="e.g. LA/25A/1234" />
          <Text label="Call-up number" k="callUpNumber" form={form} set={set} errors={errors} locked={locked} optional placeholder="e.g. NYSC/CUO/2025/123456" />
        </>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Text label="Start date" k="startDate" type="date" form={form} set={set} errors={errors} locked={locked} />
        <Text label="End date" k="endDate" type="date" form={form} set={set} errors={errors} locked={locked} />
      </div>
      <p className="-mt-2 text-[12.5px] text-muted-foreground">As on your {corps ? "posting" : "acceptance"} letter.</p>
      <Field label="Where would you like to work?" error={errors.preferredStation} lockedNow={locked.has("preferredStation")}>
        <div className="grid grid-cols-2 gap-2">
          {stations.map((s) => (
            <button key={s} type="button" disabled={locked.has("preferredStation")} onClick={() => set("preferredStation", s)} aria-pressed={form.preferredStation === s}
              className={cn("press h-12 rounded-xl border text-[15px] font-medium", form.preferredStation === s ? "border-primary bg-primary/10 text-primary" : "bg-card")}>
              {s}
            </button>
          ))}
        </div>
        <p className="text-[12.5px] text-muted-foreground">HR makes the final decision.</p>
      </Field>
    </>
  );
}

function Review({ form, goTo, confirm, setConfirm }: { form: Form; goTo: (s: number) => void; confirm: boolean; setConfirm: (v: boolean) => void }) {
  const typeLabel = useTypeLabel();
  const d = (v: string) => (v ? new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "—");
  const groups: [string, number, [string, string][]][] = [
    ["About you", 0, [
      ["Name", [form.firstName, form.middleName, form.lastName].filter(Boolean).join(" ")],
      ["Sex", form.gender === "MALE" ? "Male" : form.gender === "FEMALE" ? "Female" : "—"],
      ["Date of birth", d(form.dateOfBirth)],
      ["State of origin", form.stateOfOrigin],
      ["Phone", form.phone],
      ["Address", form.address],
    ]],
    ["Your programme", 1, [
      ["Type", form.internshipType ? typeLabel(form.internshipType) : "—"],
      ["Institution", [form.institution, form.institutionLocation].filter(Boolean).join(", ") || "—"],
      ["Course", [form.course, form.level].filter(Boolean).join(" · ") || "—"],
      ...(form.internshipType === "NYSC_IT" ? [["State code", form.stateCode || "—"], ["Call-up number", form.callUpNumber || "—"]] as [string, string][] : []),
      ["Dates", `${d(form.startDate)} to ${d(form.endDate)}`],
      ["Preferred station", form.preferredStation],
    ]],
    ["Next of kin", 2, [
      ["Name", form.nextOfKin.name],
      ["Relationship", form.nextOfKin.relationship],
      ["Phone", form.nextOfKin.phone],
    ]],
    ["Guarantor", 2, [
      ["Name", form.guarantor.name || "Not given"],
      ["Phone", form.guarantor.phone || "—"],
      ["NIN", form.guarantor.nin || "—"],
      ["Address", form.guarantor.address || "—"],
    ]],
  ];
  return (
    <>
      {groups.map(([title, s, rows]) => (
        <section key={title} className="rounded-xl border p-3.5">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-[14px] font-semibold">{title}</h3>
            <button type="button" onClick={() => goTo(s)} className="text-[13px] font-medium text-primary">Change</button>
          </div>
          <dl className="space-y-1.5 text-[14px]">
            {rows.map(([k, v]) => (
              <div key={k} className="flex gap-3">
                <dt className="w-32 shrink-0 text-muted-foreground">{k}</dt>
                <dd className="min-w-0 break-words">{v || "—"}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <label className="flex items-start gap-3 rounded-xl bg-muted/60 p-3.5 text-[14px]">
        <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[hsl(var(--primary))]" />
        I confirm these details are correct. HR will check them, and after that some can only be changed by HR.
      </label>
    </>
  );
}

function Waiting({ onRefresh, onLogout }: { onRefresh: () => void; onLogout: () => void }) {
  return (
    <div className="flex min-h-[80vh] flex-col items-center justify-center px-8 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary"><Clock className="h-7 w-7" /></span>
      <h1 className="mt-5 text-2xl font-semibold tracking-[-0.02em]">Thanks! HR is checking your details</h1>
      <p className="mt-2 text-[15px] text-muted-foreground">You&apos;ll get a notification when they&apos;re approved, usually within a working day. Then you can start using Whippie.</p>
      <Button variant="outline" className="mt-6" onClick={onRefresh}>Check again</Button>
      <button type="button" onClick={onLogout} className="mt-4 flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"><LogOut className="h-4 w-4" /> Sign out</button>
    </div>
  );
}
