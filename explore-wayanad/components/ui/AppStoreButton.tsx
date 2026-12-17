"use client";
import { useEffect, useState } from "react";
import { APP_STORE } from "@/data/site";
import { platform } from "@/lib/native";
import { mark } from "@/lib/stats";
import { panelStyles } from "./StartScreen";
import styles from "./SupportButton.module.scss";

/** Shared by both: a new tab, counted once, and Enter on it opens the store without starting the drive. */
const link = {
  href: APP_STORE, target: "_blank", rel: "noopener noreferrer",
  "aria-label": "Drive Wayanad for iPhone on the App Store (opens in a new tab)",
  onClick: () => mark("app-store"), onKeyDown: (e: React.KeyboardEvent) => e.stopPropagation(),
};

/** The title screen's App Store key on an iPhone in a browser (the same small key as "Buy Me a Chaya"). Nothing on
 * Android or a computer (the computer has PhoneApps in its panel), nor inside the iPhone app itself. */
export default function AppStoreButton() {
  const [show, setShow] = useState(false);
  useEffect(() => setShow(/iP(hone|od)/.test(navigator.userAgent) && platform() !== "ios"), []); // (after hydration: the server can't tell)
  if (!show) return null;
  return <a className={styles.key} {...link}><AppleMark className={styles.glass} /><span>App Store</span></a>;
}

/** The computer's controls panel: the phone apps. iPhone is out (December 2026); Android isn't yet. */
export function PhoneApps() {
  return (
    <div className={`${panelStyles.keyOnly} ${panelStyles.apps}`}>
      <b>Phone apps</b>
      <div>
        <a {...link}><AppleMark /><small>Download on the<strong>App Store</strong></small></a>
        <span><svg viewBox="0 0 24 24" aria-hidden><path d="M7.2 9.5h9.6v7.6a1.4 1.4 0 0 1-1.4 1.4h-.9v2.6a1.2 1.2 0 0 1-2.4 0v-2.6h-.2v2.6a1.2 1.2 0 0 1-2.4 0v-2.6h-.9a1.4 1.4 0 0 1-1.4-1.4zM4.9 9.5a1.2 1.2 0 0 1 1.2 1.2v4.8a1.2 1.2 0 0 1-2.4 0v-4.8a1.2 1.2 0 0 1 1.2-1.2zm14.2 0a1.2 1.2 0 0 1 1.2 1.2v4.8a1.2 1.2 0 0 1-2.4 0v-4.8a1.2 1.2 0 0 1 1.2-1.2zM8.5 4l-1-1.6.5-.3 1 1.7A6 6 0 0 1 12 3.2c1.1 0 2.1.2 3 .6l1-1.7.5.3-1 1.6a5 5 0 0 1 2.3 4.3H6.2A5 5 0 0 1 8.5 4zm1.3 2.3a.6.6 0 1 0 0 1.2.6.6 0 0 0 0-1.2zm4.4 0a.6.6 0 1 0 0 1.2.6.6 0 0 0 0-1.2z" /></svg><small>Coming soon<strong>Google Play</strong></small></span>
      </div>
    </div>
  );
}

const AppleMark = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M16.4 12.6c0-2.4 2-3.6 2.1-3.6a4.5 4.5 0 0 0-3.5-1.9c-1.5-.2-2.9.9-3.7.9-.8 0-1.9-.8-3.2-.8A4.7 4.7 0 0 0 4.2 9.6c-1.7 3-.4 7.4 1.2 9.8.8 1.2 1.8 2.5 3 2.4 1.2 0 1.7-.8 3.1-.8 1.5 0 1.9.8 3.2.8 1.3 0 2.1-1.2 2.9-2.4.9-1.3 1.3-2.6 1.3-2.7a4.2 4.2 0 0 1-2.5-4.1zM14 5.5a4.2 4.2 0 0 0 1-3.1 4.3 4.3 0 0 0-2.8 1.5 4 4 0 0 0-1 3 3.6 3.6 0 0 0 2.8-1.4z" /></svg>
);
