import type { Metadata } from "next";
import { OnboardingScreen } from "./OnboardingScreen";

export const metadata: Metadata = { title: "Your details · Whippie" };

export default function OnboardingPage() {
  return <OnboardingScreen />;
}
