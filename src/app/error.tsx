"use client";
import Link from "next/link";

export default function ErrorPage({
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <main
      style={{
        minHeight: "100vh",
        display: "grid",
        placeContent: "center",
        gap: 20,
        padding: 32,
        background: "#111110",
        color: "#f6f4ef",
        fontFamily: "system-ui",
      }}
    >
      <p style={{ color: "#ff895d" }}>SHORTFORGE</p>
      <h1>The studio hit a snag.</h1>
      <p>Try reopening the view to reconnect to your saved work.</p>
      <button
        onClick={retry}
        style={{
          padding: "12px 20px",
          background: "#ff895d",
          border: 0,
          borderRadius: 12,
          color: "#111",
          cursor: "pointer",
        }}
      >
        Try again
      </button>
      <Link href="/">Return to the studio</Link>
    </main>
  );
}
