"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Profile = { id: string; display_name: string | null; artist_name: string | null; avatar_url: string | null; account_type: string };
type Conversation = { id: string; conversation_type: "direct" | "group"; title: string | null; last_message_at: string; members: string[]; unread: number; label: string };
type Message = { id: string; conversation_id: string; sender_id: string; body: string; created_at: string; deleted_at: string | null };

const display = (p?: Profile) => p?.artist_name || p?.display_name || "YASUH member";
const panel = "rounded-2xl border border-[#e9e1d2] bg-white shadow-[0_12px_45px_rgba(65,49,18,.07)]";
const goldButton = "rounded-xl bg-gradient-to-r from-[#f5e5b5] via-[#c69a35] to-[#9b741e] px-4 py-2.5 text-sm font-extrabold text-white shadow-sm disabled:cursor-not-allowed disabled:opacity-50";

export default function MessagesClient({ userId, initialName }: { userId: string; initialName: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [profileMap, setProfileMap] = useState<Record<string, Profile>>({});
  const [followed, setFollowed] = useState<Profile[]>([]);
  const [isArtist, setIsArtist] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupMembers, setGroupMembers] = useState<string[]>([]);
  const [search, setSearch] = useState("");

  const loadConversations = useCallback(async () => {
    const { data: memberships, error: memberError } = await supabase
      .from("dm_conversation_members")
      .select("conversation_id,last_read_at")
      .eq("user_id", userId)
      .is("left_at", null);
    if (memberError) { setNotice("Could not load conversations: " + memberError.message); setLoading(false); return; }
    const rows = memberships || [];
    if (!rows.length) { setConversations([]); setLoading(false); return; }
    const ids = rows.map((m: any) => m.conversation_id);
    const { data: convRows, error: convError } = await supabase
      .from("dm_conversations")
      .select("id,conversation_type,title,last_message_at")
      .in("id", ids)
      .order("last_message_at", { ascending: false });
    if (convError) { setNotice("Could not load conversations: " + convError.message); setLoading(false); return; }
    const { data: memberRows } = await supabase
      .from("dm_conversation_members")
      .select("conversation_id,user_id")
      .in("conversation_id", ids)
      .is("left_at", null);
    const participantIds = Array.from(new Set((memberRows || []).map((m: any) => m.user_id)));
    const { data: profiles } = participantIds.length
      ? await supabase.from("user_profiles").select("id,display_name,artist_name,avatar_url,account_type").in("id", participantIds)
      : { data: [] as Profile[] };
    const nextMap: Record<string, Profile> = {};
    (profiles || []).forEach((p: any) => { nextMap[p.id] = p as Profile; });
    setProfileMap(current => ({ ...current, ...nextMap }));
    const built = await Promise.all((convRows || []).map(async (c: any) => {
      const members = (memberRows || []).filter((m: any) => m.conversation_id === c.id).map((m: any) => m.user_id);
      const other = members.find((id: string) => id !== userId);
      const mine = rows.find((m: any) => m.conversation_id === c.id);
      const { count } = await supabase.from("dm_messages").select("id", { count: "exact", head: true })
        .eq("conversation_id", c.id).gt("created_at", mine?.last_read_at || "1970-01-01T00:00:00Z").neq("sender_id", userId);
      return { ...c, members, unread: count || 0, label: c.conversation_type === "group" ? c.title : display(nextMap[other]) } as Conversation;
    }));
    setConversations(built);
    setLoading(false);
  }, [supabase, userId]);

  const loadFollowed = useCallback(async () => {
    const { data: ownProfile, error: profileError } = await supabase
      .from("user_profiles").select("account_type").eq("id", userId).maybeSingle();
    if (profileError) { setNotice("Could not identify your account type: " + profileError.message); return; }
    const artistMode = ownProfile?.account_type === "artist";
    setIsArtist(artistMode);
    const { data: follows, error } = artistMode
      ? await supabase.from("artist_follows").select("fan_id").eq("artist_id", userId)
      : await supabase.from("artist_follows").select("artist_id").eq("fan_id", userId);
    if (error) { setNotice("Connection list unavailable: " + error.message); return; }
    const ids = (follows || []).map((f: any) => artistMode ? f.fan_id : f.artist_id);
    if (!ids.length) { setFollowed([]); return; }
    const { data, error: peopleError } = await supabase.from("user_profiles")
      .select("id,display_name,artist_name,avatar_url,account_type").in("id", ids);
    if (peopleError) { setNotice("Could not load connected members: " + peopleError.message); return; }
    const people = (data || []) as Profile[];
    setFollowed(people);
    setProfileMap(current => ({ ...current, ...Object.fromEntries(people.map(p => [p.id, p])) }));
  }, [supabase, userId]);

  const loadMessages = useCallback(async (conversationId: string) => {
    const { data, error } = await supabase.from("dm_messages")
      .select("id,conversation_id,sender_id,body,created_at,deleted_at")
      .eq("conversation_id", conversationId).order("created_at", { ascending: true }).limit(200);
    if (error) { setNotice("Messages could not be loaded: " + error.message); return; }
    setMessages((data || []) as Message[]);
    await supabase.from("dm_conversation_members").update({ last_read_at: new Date().toISOString() })
      .eq("conversation_id", conversationId).eq("user_id", userId);
    setConversations(current => current.map(c => c.id === conversationId ? { ...c, unread: 0 } : c));
  }, [supabase, userId]);

  useEffect(() => { loadConversations(); loadFollowed(); }, [loadConversations, loadFollowed]);
  useEffect(() => {
    if (!selected) { setMessages([]); return; }
    loadMessages(selected);
    const channel = supabase.channel("yasuh-dm-" + selected)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "dm_messages", filter: "conversation_id=eq." + selected }, () => loadMessages(selected))
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [selected, supabase, loadMessages]);

  const startDirect = async (otherId: string) => {
    setNotice("");
    const { data, error } = await supabase.rpc("create_direct_conversation", { p_other_user_id: otherId });
    if (error) { setNotice(error.message); return; }
    await loadConversations();
    setSelected(data as string);
  };

  const createGroup = async () => {
    if (!groupName.trim() || groupMembers.length < 2) { setNotice("Name the group and choose at least two people you follow."); return; }
    const { data, error } = await supabase.rpc("create_group_conversation", { p_title: groupName.trim(), p_invited_user_ids: groupMembers });
    if (error) { setNotice(error.message); return; }
    setGroupOpen(false); setGroupName(""); setGroupMembers([]);
    await loadConversations(); setSelected(data as string);
  };

  const sendMessage = async (event: React.FormEvent) => {
    event.preventDefault();
    const body = draft.trim();
    if (!selected || !body || sending) return;
    setSending(true); setNotice("");
    const { error } = await supabase.from("dm_messages").insert({ conversation_id: selected, sender_id: userId, body });
    setSending(false);
    if (error) { setNotice("Message was not sent: " + error.message); return; }
    setDraft("");
    await loadMessages(selected); await loadConversations();
  };

  const blockMember = async (otherId: string) => {
    if (!window.confirm("Block this member? They will no longer be able to send messages in this conversation.")) return;
    const { error } = await supabase.from("dm_user_blocks").insert({ blocker_id: userId, blocked_id: otherId });
    if (error) setNotice("Could not block member: " + error.message);
    else { setNotice("Member blocked. Messaging between you is disabled."); await loadConversations(); }
  };

  const reportMessage = async (message: Message) => {
    const reason = window.prompt("Why are you reporting this message? (Spam, harassment, threats, or other)");
    if (!reason?.trim()) return;
    const { error } = await supabase.from("dm_message_reports").insert({
      message_id: message.id, reporter_id: userId, reported_user_id: message.sender_id,
      reason: reason.trim().slice(0, 80),
    });
    setNotice(error ? "Report could not be submitted: " + error.message : "Report submitted for review.");
  };

  const current = conversations.find(c => c.id === selected);
  const otherMember = current?.members.find(id => id !== userId);
  const visibleFollowed = followed.filter(p => display(p).toLowerCase().includes(search.toLowerCase()));

  return (
    <main className="min-h-screen bg-[radial-gradient(ellipse_at_15%_0%,rgba(198,154,53,.10),transparent_32%),#fff] px-3 pb-24 pt-8 text-[#24211b] sm:px-6">
      <div className="mx-auto max-w-6xl">
        <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div><h1 className="mt-2 text-4xl font-black tracking-tight">Messages<span className="text-[#c69a35]">.</span></h1><p className="mt-2 text-sm text-[#70695d]">{isArtist ? "Private conversations with fans who follow you" : "Private conversations with artists you follow"}</p></div>
          {!isArtist && <button className={goldButton} onClick={() => setGroupOpen(v => !v)}>＋ New group</button>}
        </header>
        {notice && <p role="status" className="mb-4 rounded-xl border border-[#e5d4ad] bg-[#fbf8f0] px-4 py-3 text-sm text-[#805f19]">{notice}</p>}
        {groupOpen && <section className={panel + " mb-5 p-5"}>
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-extrabold">Create a group chat</h2><button onClick={() => setGroupOpen(false)} className="text-sm text-[#70695d]">Close</button></div>
          <input value={groupName} onChange={e => setGroupName(e.target.value)} maxLength={80} placeholder="Group name" className="mt-3 w-full rounded-xl border border-[#e9e1d2] px-4 py-3 text-sm outline-none focus:border-[#c69a35]" />
          <p className="mt-3 text-xs text-[#70695d]">Choose 2–19 artists you follow.</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{followed.map(person => <label key={person.id} className="flex items-center gap-2 rounded-xl border border-[#eee7d8] p-3 text-sm"><input type="checkbox" checked={groupMembers.includes(person.id)} onChange={e => setGroupMembers(old => e.target.checked ? [...old, person.id] : old.filter(id => id !== person.id))} />{display(person)}</label>)}</div>
          <button onClick={createGroup} className={goldButton + " mt-4"}>Create group</button>
        </section>}
        <div className="grid min-h-[620px] gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
          <aside className={panel + " overflow-hidden"}>
            <div className="border-b border-[#eee7d8] p-4"><h2 className="font-extrabold">Your conversations</h2><p className="mt-1 text-xs text-[#8a8172]">{isArtist ? "Message fans who follow you" : "Start a chat with an artist you follow"}</p></div>
            <div className="max-h-[300px] overflow-y-auto border-b border-[#eee7d8] p-3">
              {followed.length === 0 ? <p className="p-3 text-xs text-[#8a8172]">{isArtist ? "Fans who follow you will appear here." : "Follow artists to start a private conversation."}</p> : followed.map(person => <button key={person.id} onClick={() => startDirect(person.id)} className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm hover:bg-[#fbf8f0]"><span className="font-semibold">{display(person)}</span><span className="text-xs text-[#9b741e]">Message →</span></button>)}
            </div>
            <div className="max-h-[390px] overflow-y-auto p-2">
              {loading ? <p className="p-4 text-sm text-[#8a8172]">Loading conversations…</p> : conversations.length === 0 ? <p className="p-4 text-sm text-[#8a8172]">{isArtist ? "No messages yet. Choose a fan above to start a conversation." : "No messages yet. Choose an artist above or create a group."}</p> : conversations.map(c => <button key={c.id} onClick={() => setSelected(c.id)} className={"mb-1 flex w-full items-center justify-between rounded-xl p-3 text-left " + (selected === c.id ? "bg-[#fbf3dc]" : "hover:bg-[#fbf8f0]")}><span className="min-w-0"><span className="block truncate text-sm font-bold">{c.label}</span><span className="text-[11px] text-[#8a8172]">{c.conversation_type === "group" ? "Group chat" : "Private chat"}</span></span>{c.unread > 0 && <span className="ml-2 rounded-full bg-[#c69a35] px-2 py-1 text-[10px] font-black text-white">{c.unread}</span>}</button>)}
            </div>
          </aside>
          <section className={panel + " flex min-h-[620px] flex-col overflow-hidden"}>
            {current ? <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#eee7d8] px-5 py-4"><div><h2 className="font-extrabold">{current.label}</h2><p className="mt-1 text-xs text-[#8a8172]">{current.conversation_type === "group" ? current.members.length + " members · Group conversation" : "One-on-one private conversation"}</p></div>{current.conversation_type === "direct" && otherMember && <button onClick={() => blockMember(otherMember)} className="rounded-lg border border-[#e9e1d2] px-3 py-2 text-xs font-bold text-[#8a5144]">Block member</button>}</div>
              <div className="flex-1 space-y-3 overflow-y-auto bg-[#fffdfa] p-4 sm:p-6">
                {messages.length === 0 ? <div className="grid h-full min-h-[280px] place-items-center text-center"><div><p className="text-lg font-extrabold">Start the conversation</p><p className="mt-1 text-sm text-[#8a8172]">Your messages are visible only to members of this chat.</p></div></div> : messages.map(message => <div key={message.id} className={"flex " + (message.sender_id === userId ? "justify-end" : "justify-start")}><div className={"max-w-[82%] rounded-2xl px-4 py-3 " + (message.sender_id === userId ? "bg-[#f4e8c7] text-[#3d321b]" : "border border-[#eee7d8] bg-white")}><p className="whitespace-pre-wrap break-words text-sm">{message.deleted_at ? "This message was removed." : message.body}</p><div className="mt-2 flex items-center justify-between gap-4"><span className="text-[10px] text-[#8a8172]">{message.sender_id === userId ? "You" : display(profileMap[message.sender_id])} · {new Date(message.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>{message.sender_id !== userId && <button onClick={() => reportMessage(message)} className="text-[10px] text-[#9b741e] underline">Report</button>}</div></div></div>)}
              </div>
              <form onSubmit={sendMessage} className="flex gap-2 border-t border-[#eee7d8] bg-white p-3 sm:p-4"><input value={draft} onChange={e => setDraft(e.target.value)} maxLength={4000} placeholder="Write a private message…" className="min-w-0 flex-1 rounded-xl border border-[#e9e1d2] px-4 py-3 text-sm outline-none focus:border-[#c69a35]" /><button disabled={!draft.trim() || sending} className={goldButton}>{sending ? "Sending…" : "Send"}</button></form>
            </> : <div className="grid flex-1 place-items-center p-8 text-center"><div><div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-[#fbf3dc] text-3xl text-[#9b741e]">✉</div><h2 className="mt-4 text-xl font-extrabold">Your private inbox</h2><p className="mt-2 max-w-sm text-sm leading-6 text-[#70695d]">{isArtist ? "Choose a fan who follows you to start a one-on-one chat." : "Choose an artist you follow to start a one-on-one chat, or create a group conversation."}</p><p className="mt-3 text-xs text-[#9b741e]">Signed in as {initialName}</p></div></div>}
          </section>
        </div>
      </div>
    </main>
  );
}
