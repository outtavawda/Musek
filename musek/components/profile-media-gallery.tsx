"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type MediaItem = { id: string; media_url: string; media_type: "image" | "video"; caption: string; created_at: string; storage_path: string };

export default function ProfileMediaGallery({ ownerId, canManage = false }: { ownerId: string; canManage?: boolean }) {
  const supabase = createClient();
  const [items, setItems] = useState<MediaItem[]>([]);
  const [caption, setCaption] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("profile_media").select("id,media_url,media_type,caption,created_at,storage_path")
      .eq("user_id", ownerId).order("created_at", { ascending: false }).limit(60);
    if (error) { setNotice("Gallery is not available yet. Apply the profile media migration."); return; }
    setItems((data || []) as MediaItem[]);
  }, [ownerId, supabase]);
  useEffect(() => { load(); }, [load]);
  const upload = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!file || busy) return;
    const allowed = ["image/jpeg","image/png","image/webp","image/gif","video/mp4","video/webm","video/quicktime"];
    if (!allowed.includes(file.type)) { setNotice("Choose JPG, PNG, WebP, GIF, MP4, WebM or MOV."); return; }
    if (file.size > 100 * 1024 * 1024) { setNotice("Each media file must be 100 MB or smaller."); return; }
    setBusy(true); setNotice("");
    const ext = file.name.split(".").pop()?.toLowerCase() || "bin";
    const path = ownerId + "/" + crypto.randomUUID() + "." + ext;
    const { error: storageError } = await supabase.storage.from("profile-media").upload(path, file, { upsert: false, contentType: file.type, cacheControl: "3600" });
    if (storageError) { setBusy(false); setNotice("Upload failed: " + storageError.message); return; }
    const url = supabase.storage.from("profile-media").getPublicUrl(path).data.publicUrl;
    const { error } = await supabase.from("profile_media").insert({ user_id: ownerId, storage_path: path, media_url: url, media_type: file.type.startsWith("video/") ? "video" : "image", caption: caption.trim().slice(0, 500) });
    if (error) {
      await supabase.storage.from("profile-media").remove([path]);
      setBusy(false); setNotice("Could not save gallery item: " + error.message); return;
    }
    setFile(null); setCaption("");
    const picker = document.getElementById("yasuh-profile-media") as HTMLInputElement | null;
    if (picker) picker.value = "";
    setBusy(false); setNotice("Added to your profile gallery."); await load();
  };
  const remove = async (item: MediaItem) => {
    if (!window.confirm("Remove this item from your profile gallery?")) return;
    const { error } = await supabase.from("profile_media").delete().eq("id", item.id);
    if (error) { setNotice("Could not remove item: " + error.message); return; }
    await supabase.storage.from("profile-media").remove([item.storage_path]);
    setItems(current => current.filter(row => row.id !== item.id));
  };
  return <section className="mt-8 rounded-3xl border border-amber-200/20 bg-white/[.03] p-5 sm:p-7">
    <div className="mb-5"><p className="text-[10px] font-black uppercase tracking-[.24em] text-amber-300">Photos & videos</p><h2 className="mt-1 text-2xl font-black">Media gallery</h2><p className="mt-1 text-sm text-gray-400">Moments, performances and behind-the-scenes.</p></div>
    {canManage && <form onSubmit={upload} className="mb-6 grid gap-3 rounded-2xl border border-white/10 bg-black/20 p-4">
      <input id="yasuh-profile-media" type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" onChange={e => setFile(e.target.files?.[0] || null)} className="block w-full text-xs text-gray-300 file:mr-3 file:rounded-lg file:border-0 file:bg-amber-200 file:px-3 file:py-2 file:text-xs file:font-bold file:text-black"/>
      <input value={caption} onChange={e => setCaption(e.target.value)} maxLength={500} placeholder="Add a caption (optional)" className="rounded-xl border border-white/10 bg-black/30 px-3 py-3 text-sm text-white outline-none"/>
      <button disabled={!file || busy} className="rounded-xl bg-gradient-to-r from-amber-100 via-amber-300 to-amber-600 px-4 py-3 text-sm font-black text-[#241a05] disabled:opacity-50">{busy ? "Uploading…" : "Add to gallery"}</button>
      <p className="text-[10px] text-gray-500">Photos and videos up to 100 MB. iPhone MOV videos supported.</p>
    </form>}
    {notice && <p role="status" className="mb-4 text-xs text-amber-200">{notice}</p>}
    {items.length === 0 ? <p className="rounded-2xl border border-dashed border-white/10 p-8 text-center text-sm text-gray-500">No photos or videos have been shared yet.</p> : <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {items.map(item => <article key={item.id} className="overflow-hidden rounded-2xl border border-white/10 bg-black/20">
        {item.media_type === "video" ? <video src={item.media_url} controls playsInline preload="metadata" className="max-h-[480px] w-full bg-black object-contain"/> : <img src={item.media_url} alt={item.caption || "Profile gallery image"} loading="lazy" className="max-h-[480px] w-full bg-black object-contain"/>}
        {item.caption && <p className="whitespace-pre-wrap px-4 py-3 text-sm text-gray-200">{item.caption}</p>}
        {canManage && <button type="button" onClick={() => remove(item)} className="m-3 rounded-lg border border-rose-300/30 px-3 py-2 text-xs font-bold text-rose-200">Delete</button>}
      </article>)}
    </div>}
  </section>;
}
