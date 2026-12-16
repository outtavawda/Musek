import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import SocialFeed from "./social-feed";

export default async function SocialPage() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("user_profiles")
    .select("display_name, artist_name, account_type, avatar_url")
    .eq("id", user.id).maybeSingle();
  const displayName = profile?.artist_name || profile?.display_name ||
    user.user_metadata?.display_name || "YASUH Member";
  return (
    <main className="min-h-screen bg-[#080811] px-4 pb-24 pt-5 text-white sm:px-6">
      <header className="mx-auto flex max-w-4xl items-center justify-between border-b border-white/10 pb-4">
        <div><p className="text-[10px] font-black tracking-[.25em] text-amber-300">YASUH COMMUNITY</p><h1 className="mt-1 text-2xl font-black">Social</h1></div>
        <nav className="flex items-center gap-3 text-xs"><Link href="/live" className="rounded-full border border-amber-300/40 px-4 py-2 font-bold text-amber-200">Go LIVE</Link><Link href="/profile" className="text-gray-300">Profile</Link><Link href="/dashboard" className="text-gray-300">Dashboard</Link></nav>
      </header>
      <div className="mx-auto max-w-4xl"><SocialFeed userId={user.id} displayName={displayName} avatarUrl={profile?.avatar_url || null} /></div>
      <nav className="fixed bottom-0 left-0 right-0 z-40 flex items-center justify-around border-t border-white/10 bg-[#0b0a12]/95 px-2 py-3 text-xs backdrop-blur-xl sm:hidden"><Link href="/feed">♫ Music</Link><Link href="/social" className="font-bold text-amber-200">◎ Social</Link><Link href="/live">◉ LIVE</Link><Link href="/profile">Profile</Link></nav>
    </main>
  );
}
