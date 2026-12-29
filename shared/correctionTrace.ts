export type CorrectionTrace = {
  kind: "input" | "phrase" | "word";
  source: string;
  outcome: string;
  key?: string;
  target?: string;
  path?: string;
  score?: number;
};
