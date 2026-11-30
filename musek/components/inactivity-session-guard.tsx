"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const IDLE_LIMIT_MS = 5 * 60 * 1000;
const ACTIVITY_KEY = "yasuh:last-activity";

export default function InactivitySessionGuard() {
  const pathname = usePathname();
  const router = useRouter();
  const lastActivity = useRef(Date.now());
  const signingOut = useRef(false);

  useEffect(() => {
    if (pathname === "/login" || pathname === "/signup" || pathname.startsWith("/auth/")) return;

    let mounted = true;
    const supabase = createClient();

    const markActivity = () => {
      const now = Date.now();
      lastActivity.current = now;
      try { localStorage.setItem(ACTIVITY_KEY, String(now)); } catch {}
    };

    const syncActivity = (event: StorageEvent) => {
      if (event.key !== ACTIVITY_KEY || !event.newValue) return;
      const timestamp = Number(event.newValue);
      if (Number.isFinite(timestamp)) lastActivity.current = Math.max(lastActivity.current, timestamp);
    };

    const activityEvents: Array<keyof WindowEventMap> = ["pointerdown", "keydown", "touchstart", "scroll"];
    activityEvents.forEach((eventName) => window.addEventListener(eventName, markActivity, { passive: true }));
    window.addEventListener("storage", syncActivity);

    const checkIdle = async () => {
      if (!mounted || signingOut.current || Date.now() - lastActivity.current < IDLE_LIMIT_MS) return;
      signingOut.current = true;
      activityEvents.forEach((eventName) => window.removeEventListener(eventName, markActivity));
      window.removeEventListener("storage", syncActivity);
      await supabase.auth.signOut();
      if (mounted) router.replace("/login?message=Your%20session%20ended%20after%20five%20minutes%20of%20inactivity.%20Please%20log%20in%20again.");
    };

    try {
      const stored = Number(localStorage.getItem(ACTIVITY_KEY));
      if (Number.isFinite(stored) && stored > 0) lastActivity.current = Math.max(lastActivity.current, stored);
      else markActivity();
    } catch {
      markActivity();
    }

    const interval = window.setInterval(() => { void checkIdle(); }, 1000);

    return () => {
      mounted = false;
      window.clearInterval(interval);
      activityEvents.forEach((eventName) => window.removeEventListener(eventName, markActivity));
      window.removeEventListener("storage", syncActivity);
    };
  }, [pathname, router]);

  return null;
}
