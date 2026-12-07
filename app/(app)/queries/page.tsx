import type { Metadata } from "next";
import { QueriesScreen } from "./QueriesScreen";

export const metadata: Metadata = { title: "Queries — Whippe Intern" };

export default function QueriesPage() {
  return <QueriesScreen />;
}
