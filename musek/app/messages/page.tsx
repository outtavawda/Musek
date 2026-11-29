import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import MessagesClient from "./messages-client";

export default async function MessagesPage() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("user_profiles").select("display_name").eq("id", user.id).maybeSingle();
  return <MessagesClient userId={user.id} initialName={profile?.display_name || "YASUH member"} />;
}
