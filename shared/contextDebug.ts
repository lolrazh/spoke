export type CorrectionTrace = {
  kind: "input" | "phrase" | "word";
  source: string;
  outcome: string;
  key?: string;
  target?: string;
  path?: string;
  score?: number;
};

export type ContextDebugRun = {
  schema: 1;
  id: string;
  createdAt: string;
  expected: string;
  notes: string;
  events: { atMs: number; stage: string; data: Record<string, unknown> }[];
  image?: string;
  audio: string[];
};

export type ContextDebugOverview = {
  recording: boolean;
  setId: string | null;
  root: string;
  error?: string;
  sets: { id: string; label: string }[];
  runs: { id: string; createdAt: string; expected: string; stages: string[] }[];
};
