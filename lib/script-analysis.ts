export type PersonaLineAnnotation = {
  line: number; // 1-based, clamped server-side
  comment: string; // short, comment-style
  category: "praise" | "suggestion" | "issue" | "question";
  severity: "low" | "medium" | "high";
  reaction?: "like" | "dislike" | null; // optional quick reaction for this line
};

export type PersonaAnalysis = {
  persona_name: string;
  overall: {
    comment: string; // short YouTube-style comment on the video
    liked: boolean;  // viewer would thumbs-up the video
  };
  annotations: PersonaLineAnnotation[];
};

export function personaFeedback(analysis: PersonaAnalysis): string {
  const rank = { low: 1, medium: 2, high: 3 };
  const top = analysis.annotations?.slice().sort((a, b) => rank[b.severity] - rank[a.severity])[0];
  if (top) return `[${top.category}/${top.severity}] ${top.comment}`;
  if (analysis.overall?.comment) return `Overall: ${analysis.overall.comment}`;
  return 'No specific feedback.';
}

export interface AnalysisResponse {
  lines?: { line: number; start: number; end: number; text: string }[];
  analyses?: PersonaAnalysis[];
}

// Each editor owns one whole-script analysis. Applying the response updates
// the editable text, so even a response already being decoded can go stale.
export class ScriptAnalysis {
  private pending?: AbortController;

  get active(): boolean {
    return this.pending !== undefined;
  }

  cancel(): void {
    this.pending?.abort();
    this.pending = undefined;
  }

  async run(text: string, personas: unknown[], apply: (data: AnalysisResponse) => void): Promise<void> {
    this.cancel();
    const request = new AbortController();
    this.pending = request;
    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, personas }),
        signal: request.signal,
      });
      if (request.signal.aborted) return;
      const data = await response.json();
      if (request.signal.aborted) return;
      if (!response.ok) throw new Error(data?.error || 'API error');
      apply(data);
    } catch (error) {
      if (!request.signal.aborted) throw error;
    } finally {
      if (this.pending === request) this.pending = undefined;
    }
  }
}
