"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api/client";
import { authHeaders } from "@/features/auth/auth.api";
import type { ApiResponse } from "@/types";

const auth = () => ({ headers: authHeaders() });

export type TimeOffType = "SICK" | "MATERNITY" | "EXAM" | "MARRIAGE" | "COMPASSIONATE" | "BEREAVEMENT" | "OTHER";
export type TimeOffStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";

export const TIME_OFF_LABEL: Record<TimeOffType, string> = {
  SICK: "Sick / medical",
  MATERNITY: "Maternity",
  EXAM: "Exam",
  MARRIAGE: "Marriage",
  COMPASSIONATE: "Compassionate",
  BEREAVEMENT: "Bereavement",
  OTHER: "Other",
};

export interface TimeOff {
  _id: string;
  type: TimeOffType;
  startDate: string;
  endDate: string;
  reason: string;
  attachment?: { name: string; mime: string; size: number };
  status: TimeOffStatus;
  decisionNote?: string;
  decidedAt?: string;
  createdAt: string;
}

export type QueryStatus = "OPEN" | "ANSWERED" | "CLOSED";
export type QueryOutcome = "EXPLANATION_ACCEPTED" | "WARNING" | "ALLOWANCE_CUT" | "WITHDRAWN";
export const OUTCOME_LABEL: Record<QueryOutcome, string> = {
  EXPLANATION_ACCEPTED: "Explanation accepted",
  WARNING: "Warning given",
  ALLOWANCE_CUT: "Allowance cut",
  WITHDRAWN: "Withdrawn by HR",
};

export interface InternQuery {
  _id: string;
  subject: string;
  body: string;
  dates: string[];
  dueAt: string;
  status: QueryStatus;
  response?: string;
  respondedAt?: string;
  outcome?: QueryOutcome;
  outcomeNote?: string;
  cutAmount?: number;
  createdAt: string;
}

interface Page<T> { data: T[]; total: number }
const msg = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

export const timeOffDocPath = (id: string) => `/api/v1/time-off/${id}/attachment`;

/** Monday–Friday days between two YYYY-MM-DD dates, inclusive. */
export function weekdays(from: string, to: string) {
  let n = 0;
  for (let t = Date.parse(from.slice(0, 10)); t <= Date.parse(to.slice(0, 10)); t += 86_400_000) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) n++;
  }
  return n;
}

export function useMyTimeOff() {
  return useQuery({
    queryKey: ["time-off", "mine"],
    queryFn: async () => (await api.get<ApiResponse<Page<TimeOff>>>("/api/v1/time-off?limit=50", auth())).data?.data ?? [],
  });
}

export function useAskForTimeOff() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { type: TimeOffType; startDate: string; endDate: string; reason: string; uploadId?: string }) =>
      api.post<ApiResponse<{ timeOff: TimeOff }>>("/api/v1/time-off", body, auth()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["time-off"] });
      toast.success("Sent to HR. You'll get a notification when they decide.");
    },
    onError: (e) => toast.error(msg(e, "Couldn't send your request. Try again.")),
  });
}

export function useCancelTimeOff() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<ApiResponse<unknown>>(`/api/v1/time-off/${id}/cancel`, {}, auth()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["time-off"] });
      toast.success("Request cancelled.");
    },
    onError: (e) => toast.error(msg(e, "Couldn't cancel. Try again.")),
  });
}

export function useMyQueries() {
  return useQuery({
    queryKey: ["queries", "mine"],
    queryFn: async () => (await api.get<ApiResponse<Page<InternQuery>>>("/api/v1/queries?limit=50", auth())).data?.data ?? [],
    staleTime: 60_000,
  });
}

export function useRespondToQuery() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) =>
      api.post<ApiResponse<{ query: InternQuery }>>(`/api/v1/queries/${id}/respond`, { text }, auth()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["queries"] });
      toast.success("Your reply has been sent to HR.");
    },
    onError: (e) => toast.error(msg(e, "Couldn't send your reply. Try again.")),
  });
}
