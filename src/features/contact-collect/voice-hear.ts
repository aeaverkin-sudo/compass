/**
 * whisper-1 verbose_json. A segment is speech when its no_speech_prob is
 * below Whisper's own 0.6 cutoff and it has text. Hallucinated words on
 * silence stay in `text`; they must not reach the form.
 */
const NO_SPEECH = 0.6;

export type HeardSegment = {
  text?: unknown;
  no_speech_prob?: unknown;
};

export type HeardTranscript = {
  text?: unknown;
  segments?: HeardSegment[];
};

/** Speech segments only. A silent fragment is dropped even when another one spoke. */
export function transcriptIfSpeech(payload: HeardTranscript): string | null {
  const segments = Array.isArray(payload.segments) ? payload.segments : [];
  const parts: string[] = [];
  for (const segment of segments) {
    const bit = typeof segment.text === "string" ? segment.text.trim() : "";
    const prob = typeof segment.no_speech_prob === "number" ? segment.no_speech_prob : 1;
    if (bit && prob < NO_SPEECH) parts.push(bit);
  }
  const text = parts.join(" ").replace(/\s+/g, " ").trim();
  return text || null;
}
