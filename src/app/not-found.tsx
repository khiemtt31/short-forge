import Link from "next/link";

export default function NotFound() {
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
      <p style={{ color: "#ff895d" }}>SHORTFORGE / 404</p>
      <h1>This scene hasn’t been written.</h1>
      <p>Head back to your studio to pick up where you left off.</p>
      <Link style={{ color: "#ff895d" }} href="/">
        Back to the studio →
      </Link>
    </main>
  );
}
