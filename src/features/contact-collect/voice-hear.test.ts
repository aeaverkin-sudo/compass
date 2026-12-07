import assert from "node:assert/strict";
import test from "node:test";

const { transcriptIfSpeech } = await import("./voice-hear.ts");

test("silence and room noise with words are not speech", () => {
  assert.equal(
    transcriptIfSpeech({
      text: "Lee Deok-young, MBC News",
      segments: [{ text: " Lee Deok-young, MBC News", no_speech_prob: 0.94 }],
    }),
    null,
  );
  assert.equal(
    transcriptIfSpeech({
      text: "you",
      segments: [{ text: " you", no_speech_prob: 0.81 }],
    }),
    null,
  );
  assert.equal(transcriptIfSpeech({ text: "   ", segments: [{ text: "", no_speech_prob: 0.1 }] }), null);
  assert.equal(transcriptIfSpeech({ text: "" }), null);
});

test("a mixed recording keeps only the spoken fragment", () => {
  assert.equal(
    transcriptIfSpeech({
      text: "Сергей Петров MBC News",
      segments: [
        { text: " Сергей Петров", no_speech_prob: 0.17 },
        { text: " MBC News", no_speech_prob: 0.95 },
      ],
    }),
    "Сергей Петров",
  );
  assert.equal(
    transcriptIfSpeech({
      text: "MBC News",
      segments: [],
    }),
    null,
  );
});

test("a quietly spoken name is speech, including beside a silent segment", () => {
  assert.equal(
    transcriptIfSpeech({
      text: "Сергей Петров",
      segments: [{ text: " Сергей Петров", no_speech_prob: 0.22 }],
    }),
    "Сергей Петров",
  );
  assert.equal(
    transcriptIfSpeech({
      text: "Сергей",
      segments: [
        { text: " ", no_speech_prob: 0.97 },
        { text: " Сергей", no_speech_prob: 0.41 },
      ],
    }),
    "Сергей",
  );
});
