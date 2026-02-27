export type ResearchEffort = "low" | "medium" | "high";

export interface ResearchRequest {
  location: string;
  distance: string;
  what: string;
  filter: string;
  effort: ResearchEffort;
  model: string;
}
