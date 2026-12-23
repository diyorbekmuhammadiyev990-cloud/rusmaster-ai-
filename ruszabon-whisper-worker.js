import { pipeline, env } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1";

env.allowLocalModels = false;
env.useBrowserCache = true;

let transcriber = null;
let loading = false;

self.onmessage = async (event) => {
  const message = event.data || {};

  if (message.type === "init") {
    if (transcriber || loading) return;
    loading = true;
    try {
      transcriber = await pipeline(
        "automatic-speech-recognition",
        "Xenova/whisper-tiny",
        {
          device: "wasm",
          dtype: "q8",
          progress_callback: (progress) => {
            self.postMessage({ type: "progress", progress });
          }
        }
      );
      loading = false;
      self.postMessage({ type: "ready" });
    } catch (error) {
      loading = false;
      self.postMessage({
        type: "error",
        message: error?.message || "Whisper modelini yuklab bo‘lmadi."
      });
    }
    return;
  }

  if (message.type === "transcribe") {
    if (!transcriber) {
      self.postMessage({ type: "error", id: message.id, message: "Nutq modeli hali tayyor emas." });
      return;
    }
    try {
      const audio = new Float32Array(message.audio);
      const result = await transcriber(audio, {
        sampling_rate: 16000,
        task: "transcribe"
      });
      self.postMessage({
        type: "result",
        id: message.id,
        text: String(result?.text || "").trim()
      });
    } catch (error) {
      self.postMessage({
        type: "error",
        id: message.id,
        message: error?.message || "Nutqni tanishda xatolik."
      });
    }
  }
};
