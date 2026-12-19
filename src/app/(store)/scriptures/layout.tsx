import { Noto_Serif_Devanagari } from "next/font/google";
import "./scripture.css";

/** Devanagari text face for verses, loaded only on the scripture pages (self-hosted by next/font: no CSP change). */
const devaText = Noto_Serif_Devanagari({ subsets: ["devanagari"], weight: ["400", "600"], variable: "--font-deva-text", display: "swap" });

export default function ScripturesLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${devaText.variable} vv-scripture`}>{children}</div>;
}
