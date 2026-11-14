import { vi } from "vitest";

// Next.js enforces this import boundary during its build. Unit tests run in Node.
vi.mock("server-only", () => ({}));
