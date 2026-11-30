"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

const IDLE_LIMIT_MS = 5 * 60 * 1000;
const ACTIVITY_KEY = "yasuh:last-activity";

export default function InactivitySessionGuard() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    let mounted = true;
    const loginRoute = pathname === "/login" || pathname === "/signup" || pathname.startsWith("/auth/");
    if (loginRoute) {
      try { localStorage.setItem(ACTIVITY_KEY, String(Date.now())); } catch {}
      return;
    }

    const supabase = createClient();
    let authenticated = false;
    let signingOut = false;
    let lastActivity = Date.now();

    const markActivity = () => {
      const now = Date.now();
      lastActivity = now;
      try { localStorage.setItem(ACTIVITY_KEY, String(now)); } catch {}
    };

    const syncActivity = (event: StorageEvent) => {
      if (event.key !== ACTIVITY_KEY || !event.newValue) return;
      const timestamp = Number(event.newValue);
      if (Number.isFinite(timestamp)) lastActivity = Math.max(lastActivity, timestamp);
    };

    const activityEvents: Array<keyof WindowEventMap> = ["pointerdown", "keydown", "touchstart", "scroll"];
    let interval: number | undefined;
    const onActivity = () => { if (authenticated && !signingOut) markActivity(); };

    const checkIdle = async () => {
      if (!mounted || !authenticated || signingOut || Date.now() - lastActivity < IDLE_LIMIT_MS) return;
      signingOut = true;
      activityEvents.forEach((eventName) => window.removeEventListener(eventName, onActivity));
      window.removeEventListener("storage", syncActivity);
      await supabase.auth.signOut();
      if (mounted) router.replace("/login?message=Your%20session%20ended%20after%20five%20minutes%20of%20inactivity.%20Please%20log%20in%20again.");
    };

    void supabase.auth.getUser().then(({ data: { user } }) => {
      if (!mounted || !user) return;
      authenticated = true;
      try {
        const stored = Number(localStorage.getItem(ACTIVITY_KEY));
        lastActivity = Number.isFinite(stored) && stored > 0 ? stored : Date.now();
      } catch { lastActivity = Date.now(); }
      activityEvents.forEach((eventName) => window.addEventListener(eventName, onActivity, { passive: true }));
      window.addEventListener("storage", syncActivity);
      interval = window.setInterval(() => { void checkIdle(); }, 1000);
      void checkIdle();
    });

    return () => {
      mounted = false;
      if (interval !== undefined) window.clearInterval(interval);
      activityEvents.forEach((eventName) => window.removeEventListener(eventName, onActivity));
      window.removeEventListener("storage", syncActivity);
    };
  }, [pathname, router]);

  return null;
}
