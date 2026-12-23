import { HttpApi } from "./http";
import { MockApi } from "./mock";
import type { LabApi } from "./types";

export const simulated = import.meta.env.VITE_BACKEND !== "http";
export const api: LabApi = simulated ? new MockApi() : new HttpApi();
