"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api/client";
import { authHeaders } from "@/features/auth/auth.api";
import type { ApiResponse } from "@/types";
import { INTERN_ME_KEY } from "@/features/dashboard/dashboard.hooks";

export type Gate = "FORM" | "WAITING" | "NONE";

export interface OnboardingValues {
  firstName: string;
  middleName?: string;
  lastName: string;
  gender?: "MALE" | "FEMALE";
  dateOfBirth?: string;
  stateOfOrigin?: string;
  phone?: string;
  address?: string;
  internshipType?: "INTERNSHIP" | "NYSC_IT";
  institution?: string;
  institutionLocation?: string;
  course?: string;
  level?: string;
  stateCode?: string;
  callUpNumber?: string;
  startDate?: string;
  endDate?: string;
  preferredStation?: string;
  nextOfKin?: { name?: string; relationship?: string; phone?: string };
  guarantor?: { name?: string; phone?: string; nin?: string; address?: string };
}

export interface MyOnboarding {
  gate: Gate;
  status: "NOT_STARTED" | "SUBMITTED" | "CHANGES_REQUESTED" | "APPROVED";
  note: string | null;
  missing: string[];
  /** Details HR has checked: shown read-only */
  locked: string[];
  values: OnboardingValues;
}

export const ONBOARDING_KEY = ["onboarding", "me"] as const;

export function useMyOnboarding() {
  return useQuery({
    queryKey: ONBOARDING_KEY,
    queryFn: async () => (await api.get<ApiResponse<MyOnboarding>>("/api/v1/interns/me/onboarding", { headers: authHeaders() })).data,
    staleTime: 60_000,
    retry: 2,
  });
}

export function useSubmitOnboarding(onDone?: (r: MyOnboarding) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: OnboardingValues & { confirm: true }) =>
      (await api.put<ApiResponse<MyOnboarding>>("/api/v1/interns/me/onboarding", body, { headers: authHeaders() })).data,
    onSuccess: (r) => {
      qc.setQueryData(ONBOARDING_KEY, r);
      void qc.invalidateQueries({ queryKey: INTERN_ME_KEY });
      void qc.invalidateQueries({ queryKey: ["face"] });
      onDone?.(r);
    },
    onError: (err) => {
      const e = err as ApiError;
      const field = e.body?.errors?.[0];
      toast.error(field ? `${field.field.replace(/^body\./, "")}: ${field.message}` : e.message || "Couldn't send your details. Try again.");
    },
  });
}

export function useChangeRequest(onDone?: () => void) {
  return useMutation({
    mutationFn: (message: string) => api.post("/api/v1/interns/me/change-request", { message }, { headers: authHeaders() }),
    onSuccess: () => { toast.success("Sent to HR. They'll update it and let you know."); onDone?.(); },
    onError: (err) => toast.error((err as Error).message || "Couldn't send. Try again."),
  });
}

/** Nigeria's 36 states and the FCT, for "state of origin". */
export const NIGERIAN_STATES = [
  "Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue", "Borno", "Cross River", "Delta",
  "Ebonyi", "Edo", "Ekiti", "Enugu", "FCT (Abuja)", "Gombe", "Imo", "Jigawa", "Kaduna", "Kano", "Katsina",
  "Kebbi", "Kogi", "Kwara", "Lagos", "Nasarawa", "Niger", "Ogun", "Ondo", "Osun", "Oyo", "Plateau", "Rivers",
  "Sokoto", "Taraba", "Yobe", "Zamfara",
];
