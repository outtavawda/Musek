
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import MusicPlayer from "../discover-music/music-player";

export default async function FollowingPage() {
  const supabase = createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await supabase
    .from("user_profiles")
    .select("account_type")
    .eq("id", user.id)
    .maybeSingle();

  if (profile?.account_type !== "fan") {
    return (
      <main className="yasuh-follow-theme pageWrap">
        <section className="authCard">
          <h1 style={{ marginTop: "10px", color: "#201b12", fontSize: "clamp(2.2rem, 5vw, 3.6rem)", lineHeight: 1.05, letterSpacing: "-0.045em", fontWeight: 850 }}>Following</h1>
          <p>This music feed is available to Fan accounts.</p>
          <Link href="/dashboard">Back to Dashboard</Link>
        </section>
      </main>
    );
  }

  const { data: follows, error: followsError } = await supabase
    .from("artist_follows")
    .select("artist_id")
    .eq("fan_id", user.id);

  if (followsError) {
    return (
      <main className="pageWrap" style={{ minHeight: "100vh", position: "relative", overflow: "hidden", padding: "28px 20px 64px", background: "radial-gradient(ellipse at 12% 8%, rgba(224,190,112,0.22), transparent 34%), radial-gradient(ellipse at 92% 26%, rgba(232,220,190,0.52), transparent 38%), linear-gradient(145deg, #fffdf8 0%, #f7f3e9 48%, #ffffff 100%)", color: "#211d15" }}>
        <section className="authCard">
          <h1>Following</h1>
          <p>Unable to load your followed artists.</p>
          <p className="muted">{followsError.message}</p>
        </section>
      </main>
    );
  }

  const artistIds = (follows || []).map((follow) => follow.artist_id);

  let songs: {
    id: string;
    title: string;
    artistName: string;
    genre: string;
    audioUrl: string | null;
    artworkUrl: string | null;
  }[] = [];

  if (artistIds.length > 0) {
    const { data: tracks } = await supabase
      .from("music_tracks")
      .select("id, title, genre, artist_id, audio_path, cover_art_path, created_at")
      .in("artist_id", artistIds)
      .eq("status", "published")
      .order("created_at", { ascending: false });

    const { data: artists } = await supabase
      .from("user_profiles")
      .select("id, artist_name, display_name, avatar_url")
      .in("id", artistIds)
      .eq("account_type", "artist");

    const artistMap = new Map(
      (artists || []).map((artist) => [
        artist.id,
        {
          name: artist.artist_name || artist.display_name || "YASUH Artist",
          avatar: artist.avatar_url,
        },
      ])
    );

    songs = await Promise.all(
      (tracks || []).map(async (track) => {
        const { data: audio } = await supabase.storage
          .from("music-tracks")
          .createSignedUrl(track.audio_path, 3600);

        const artist = artistMap.get(track.artist_id);

        let artworkUrl = artist?.avatar || null;

        if (track.cover_art_path) {
          const { data: cover } = await supabase.storage
            .from("song-cover-art")
            .createSignedUrl(track.cover_art_path, 3600);

          if (cover?.signedUrl) {
            artworkUrl = cover.signedUrl;
          }
        }

        return {
          id: track.id,
          title: track.title,
          artistName: artist?.name || "YASUH Artist",
          genre: track.genre || "",
          audioUrl: audio?.signedUrl || null,
          artworkUrl,
        };
      })
    );
  }

  return (
    <main className="pageWrap">
      <nav className="nav" style={{ maxWidth: "1120px", margin: "0 auto 34px", padding: "14px 18px", border: "1px solid rgba(174,137,58,0.18)", borderRadius: "18px", background: "rgba(255,255,255,0.72)", boxShadow: "0 10px 34px rgba(65,49,18,0.06)", backdropFilter: "blur(14px)" }}>
        <Link className="brand" href="/">
          YASUH<span>.</span>
        </Link>

        <Link className="secondaryButton" href="/discover">
          Discover
        </Link>
      </nav>

      <section className="authCard profileCard" style={{ position: "relative", zIndex: 1, maxWidth: "1120px", margin: "0 auto", padding: "clamp(26px, 5vw, 52px)", border: "1px solid rgba(183,145,62,0.24)", borderRadius: "30px", background: "linear-gradient(145deg, rgba(255,255,255,0.96), rgba(255,252,243,0.94))", boxShadow: "0 24px 70px rgba(62,48,20,0.10), inset 0 1px 0 rgba(255,255,255,0.9)", color: "#211d15" }}>
        <p className="eyebrow">YOUR MUSIC COMMUNITY</p>

        <h1>Following</h1>

        <p className="muted">
          Music from the artists you follow.
        </p>

        <p>
          Following <strong>{artistIds.length}</strong>{" "}
          {artistIds.length === 1 ? "artist" : "artists"}
        </p>

        {songs.length > 0 ? (
          <>
            <h2>Latest Music</h2>
            <MusicPlayer songs={songs} />
          </>
        ) : (
          <div style={{ marginTop: "30px" }}>
            <h2>Your feed is waiting</h2>
            <p className="muted">
              Follow artists to see their published music here.
            </p>
            <Link className="primaryButton" href="/discover">
              Discover Artists
            </Link>
          </div>
        )}

        <p className="muted small" style={{ marginTop: "30px" }}>
          <Link href="/dashboard">← Back to Dashboard</Link>
        </p>
      </section>
    </main>
  );
}
