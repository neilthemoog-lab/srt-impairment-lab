import { HttpApi } from "./http";
import { MockApi } from "./mock";
import type { LabApi } from "./types";

// `npm run dev` simulates; `npm run dev:http` and production builds talk to the backend.
const backend = import.meta.env.VITE_BACKEND ?? (import.meta.env.DEV ? "mock" : "http");
export const simulated = backend === "mock";
export const api: LabApi = simulated ? new MockApi() : new HttpApi();
