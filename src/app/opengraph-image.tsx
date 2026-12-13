import { ImageResponse } from "next/og";

export const alt = "Videlity · Oops Protocol Production Hub";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          background:
            "radial-gradient(ellipse 80% 55% at 50% -10%, rgba(232, 59, 74, 0.42), rgba(9, 7, 8, 1) 70%)",
          backgroundColor: "#090708",
          color: "#f6eeee",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
          <div
            style={{
              width: "56px",
              height: "56px",
              borderRadius: "16px",
              background: "#e83b4a",
              color: "#0c0709",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "32px",
              fontWeight: 800,
            }}
          >
            V
          </div>
          <div style={{ display: "flex", fontSize: "34px", fontWeight: 700 }}>
            videlity
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "18px",
            maxWidth: "920px",
          }}
        >
          <div
            style={{
              display: "flex",
              fontSize: "66px",
              fontWeight: 700,
              lineHeight: 1.08,
              letterSpacing: "-2px",
            }}
          >
            Store the work. Make the video.
          </div>
          <div
            style={{
              display: "flex",
              fontSize: "26px",
              lineHeight: 1.45,
              color: "#c6b0b5",
            }}
          >
            Oops Protocol production hub for YouTube Shorts and long-form
            videos — storyboards, Edit Hub bins, offline sync, and CapCut
            handoff.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: "1px solid rgba(255, 118, 130, 0.22)",
            paddingTop: "24px",
            fontSize: "20px",
            color: "#a68e93",
          }}
        >
          <div style={{ display: "flex" }}>videlity.vercel.app</div>
          <div style={{ display: "flex", color: "#ff7480" }}>
            Oops Protocol · English Workspace
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
