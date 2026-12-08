import "server-only";

import {
  readVoiceReply,
  nameSourceConfirmed,
  voiceResponseFormat,
  type VoiceReply,
} from "@/features/contact-collect/apply-voice-form";
import {
  contactReading,
  parseContactLocal,
  type ContactReading,
} from "@/features/contact-collect/parse-contact";
import { spokenWordCount, type VoiceForm } from "@/features/contact-collect/voice-dialog";
import { transcriptIfSpeech, type HeardTranscript } from "@/features/contact-collect/voice-hear";

/**
 * Photo, voice, and messy text. The key stays in the host environment.
 * Without it, a photo or a recording is refused and text stays on the local provider.
 */

const CHAT_URL = "https://api.openai.com/v1/chat/completions";
const AUDIO_URL = "https://api.openai.com/v1/audio/transcriptions";
const MODEL = "gpt-4o-mini";
const IMAGE_MAX = 4 * 1024 * 1024;
const AUDIO_MAX = 8 * 1024 * 1024;
const TEXT_MAX = 4000;

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

const ASK_ENGLISH = `The source may be any language. Write every field value in English.
Translate a job title and the free-text note into natural English and keep the meaning. Example: Основатель → Founder.
For a person's name, a company, and an event title, use the Latin spelling from the source. If there is none, transliterate. Example: Антон Аверкин → Anton Averkin. Keep Northline Studio and Web Summit as written.
Do not translate phones, emails, @nicks, or links. Keep a leading +, the digits, the domain, the nick, and the link address. Keep WhatsApp and Telegram marks.
If a value was not given, leave it empty. Do not invent it.`;

const ASK_DATA = `Read one person into JSON only, with no markdown.
Shape: {"displayName":"","position":"","company":"","note":"","lines":[],"lineFlags":[]}
lines are phones, emails, @telegram names, or links, each one string.
lineFlags is optional: [{"value":"+44…","flags":["wa"]}] or ["tg"] when WhatsApp/Telegram is marked on the card.
Copy only what is written. Do not invent a country code. Keep a leading + if it was there.
Do not include sets. If there is no contact, return empty strings and an empty lines array.
${ASK_ENGLISH}`;

const ASK_VOICE = `Extract contact details from the transcript and apply them to the current form.
Ignore filler words and false starts. Follow the latest explicit correction.
Keep spoken phone digits and number groups in order. Never add a digit or a country code.
For emails and handles, follow spelled letters, digits, and punctuation exactly.
Add a new line when the speaker gives a second number. Replace only the line they identify.
Put named events and places in the note.
If a value is unclear, keep that field as it is and list it in "unclear".
Update the current contact using the latest spoken transcript.
Start with the current form. Copy every field the speaker did not address exactly as it is, including its spelling, script and case.
Apply the English-language rules only to a value the speaker gives or corrects in this recording. A bare introduction counts: "Сергей, компания Север" gives both a person's name and a company.
For a new name, prefer the Latin spelling the speaker specifies. Otherwise transliterate it. Preserve capitalization such as McDonald.
An email address, handle, domain or company name is not evidence of the person's name. "Добавь почту petrov@example.com" changes only the email, even when the current surname is Петров.
Translate a newly dictated job title into natural English while preserving its meaning. Use CEO when the speaker says CEO.
For a company, use the spelling given or transliterate what was clearly heard. If unclear, keep its current value and add "company" to unclear. Never guess a better-known brand.
Translate a newly dictated note into natural English. For an event title, keep the Latin spelling the speaker gives or transliterate it. When the speaker addresses another field, copy the current note exactly, including its spelling, script and case.
nameSource is the exact words from this transcript that introduce or correct the person's name, or an empty string when this recording does not name them. Do not copy a name out of an email, a handle, or a link.
{"lineId":null,"kind":"phone","value":"+447700900123","flags":["wa"]}
{"lineId":null,"kind":"telegram","value":"Telegram / @radiotest","flags":[]}
{"event":"","place":"","context":"","replace":false}`;

export type ParseInput = {
  text?: string;
  image?: { mime: string; bytes: Uint8Array };
  audio?: { mime: string; bytes: Uint8Array; name: string };
  /** Current form, audio only. Not logged and not stored. */
  voiceForm?: VoiceForm | null;
  /** Set by the route. False never calls OpenAI, even when a key is present. */
  openai?: boolean;
};

export type ParseResult =
  | { ok: true; draft: ContactReading; words?: number }
  | { ok: true; voice: VoiceReply; words?: number; nameHeard?: boolean }
  | { ok: false; status: number; error: string; available?: false };

export function gptConfigured() {
  return Boolean(process.env.OPENAI_API_KEY?.trim());
}

function key() {
  return process.env.OPENAI_API_KEY?.trim() ?? "";
}

const EMPTY_FORM: VoiceForm = {
  displayName: "",
  position: "",
  company: "",
  note: "",
  lines: [],
};

const VOICE_KINDS = new Set(["phone", "email", "telegram", "whatsapp", "instagram", "link", "other"]);

function voiceUserContent(transcript: string, form: VoiceForm | null | undefined) {
  const current = form ?? EMPTY_FORM;
  const prompt = {
    displayName: current.displayName,
    position: current.position,
    company: current.company,
    contacts: current.lines.map((line) => ({
      lineId: line.lineId,
      kind: VOICE_KINDS.has(line.kind) ? line.kind : "other",
      value: line.value,
      flags: line.flags,
    })),
    note: { event: "", place: "", context: current.note, replace: false },
    removed: [],
    unclear: [],
  };
  return `Current form JSON:\n${JSON.stringify(prompt)}\n\nSpoken transcript:\n${transcript}`;
}

async function complete(system: string, content: unknown, voice: boolean): Promise<unknown | ParseResult> {
  let response: Response;
  try {
    response = await fetch(CHAT_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${key()}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0,
        response_format: voice ? voiceResponseFormat() : { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content },
        ],
      }),
      signal: AbortSignal.timeout(25000),
    });
  } catch (error) {
    console.error("[external-contacts] read", error instanceof Error ? error.name : "fetch");
    return { ok: false, status: 502, error: "Could not read that." };
  }
  if (!response.ok) {
    console.error("[external-contacts] read", response.status);
    return { ok: false, status: 502, error: "Could not read that." };
  }
  const body = (await response.json().catch(() => null)) as {
    choices?: { message?: { content?: string } }[];
  } | null;
  const raw = body?.choices?.[0]?.message?.content ?? "";
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return { ok: false, status: 502, error: "Could not read that." };
  }
}

function isFailure(value: unknown): value is Extract<ParseResult, { ok: false }> {
  return Boolean(value && typeof value === "object" && "ok" in value && (value as { ok?: boolean }).ok === false);
}

async function chat(content: unknown): Promise<ParseResult> {
  const parsed = await complete(ASK_DATA, content, false);
  if (isFailure(parsed)) return parsed;
  return { ok: true, draft: contactReading(parsed, { allowSets: false }) };
}

/** The voice form filler. One model call. The name is accepted only when `nameSource` is in the transcript. */
export async function readSpokenForm(form: VoiceForm | null, transcript: string): Promise<ParseResult> {
  return chatVoice(form, transcript);
}

async function chatVoice(form: VoiceForm | null, transcript: string): Promise<ParseResult> {
  const parsed = await complete(ASK_VOICE, voiceUserContent(transcript, form), true);
  if (isFailure(parsed)) return parsed;
  const voice = readVoiceReply(parsed, transcript);
  if (!voice) return { ok: false, status: 502, error: "Could not read that." };
  return { ok: true, voice, nameHeard: nameSourceConfirmed(transcript, voice.nameSource) };
}

async function transcribe(audio: NonNullable<ParseInput["audio"]>): Promise<string | ParseResult> {
  const body = new FormData();
  const copy = audio.bytes.buffer.slice(
    audio.bytes.byteOffset,
    audio.bytes.byteOffset + audio.bytes.byteLength,
  ) as ArrayBuffer;
  body.set("model", "whisper-1");
  body.set("response_format", "verbose_json");
  body.set("file", new Blob([copy], { type: audio.mime || "audio/webm" }), audio.name);
  let response: Response;
  try {
    response = await fetch(AUDIO_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${key()}` },
      body,
      signal: AbortSignal.timeout(25000),
    });
  } catch (error) {
    console.error("[external-contacts] hear", error instanceof Error ? error.name : "fetch");
    return { ok: false, status: 502, error: "Could not hear that." };
  }
  if (!response.ok) {
    console.error("[external-contacts] hear", response.status);
    return { ok: false, status: 502, error: "Could not hear that." };
  }
  const payload = (await response.json().catch(() => null)) as HeardTranscript | null;
  if (!payload) return "";
  return transcriptIfSpeech(payload) ?? "";
}

/** OpenAI only when the route passes openai. Text without it stays on the local reader. */
export async function parseContactInput(input: ParseInput): Promise<ParseResult> {
  const text = input.text?.trim() ?? "";
  if (!input.image && !input.audio && !text) return { ok: false, status: 400, error: "Nothing to read." };
  if (text.length > TEXT_MAX) return { ok: false, status: 400, error: "That is too long." };
  if (input.image && input.image.mime === "image/jpg") input.image.mime = "image/jpeg";
  if (input.image && !IMAGE_TYPES.has(input.image.mime)) return { ok: false, status: 400, error: "Use a photo." };
  if (input.image && input.image.bytes.byteLength > IMAGE_MAX) {
    return { ok: false, status: 400, error: "That photo is too large." };
  }
  if (input.audio && input.audio.bytes.byteLength > AUDIO_MAX) {
    return { ok: false, status: 400, error: "That recording is too large." };
  }
  if (input.openai !== true || !gptConfigured()) {
    if (input.image || input.audio) return { ok: false, status: 503, error: "Reading is not ready.", available: false };
    return { ok: true, draft: contactReading(parseContactLocal(text), { allowSets: false }) };
  }
  if (input.audio) {
    const heard = await transcribe(input.audio);
    if (typeof heard !== "string") return heard;
    if (!heard) return { ok: false, status: 422, error: "Could not hear that." };
    const result = await chatVoice(input.voiceForm ?? null, heard);
    if (!result.ok) return result;
    return { ...result, words: spokenWordCount(heard) };
  }
  if (input.image) {
    const base64 = Buffer.from(input.image.bytes).toString("base64");
    return chat([
      { type: "text", text: "Read this card or badge." },
      { type: "image_url", image_url: { url: `data:${input.image.mime};base64,${base64}` } },
    ]);
  }
  return chat(text);
}
