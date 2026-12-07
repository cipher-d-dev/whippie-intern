import type { Metadata } from "next";
import { TimeOffScreen } from "./TimeOffScreen";

export const metadata: Metadata = { title: "Time off — Whippe Intern" };

export default function TimeOffPage() {
  return <TimeOffScreen />;
}
