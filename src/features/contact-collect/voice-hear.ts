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

/** The transcript when someone spoke. Null for silence, noise, or an empty read. */
export function transcriptIfSpeech(payload: HeardTranscript): string | null {
  const text = typeof payload.text === "string" ? payload.text.trim() : "";
  if (!text) return null;
  const segments = Array.isArray(payload.segments) ? payload.segments : null;
  if (!segments || segments.length === 0) return text;
  const spoke = segments.some((segment) => {
    const bit = typeof segment.text === "string" ? segment.text.trim() : "";
    const prob = typeof segment.no_speech_prob === "number" ? segment.no_speech_prob : 1;
    return bit.length > 0 && prob < NO_SPEECH;
  });
  return spoke ? text : null;
}
