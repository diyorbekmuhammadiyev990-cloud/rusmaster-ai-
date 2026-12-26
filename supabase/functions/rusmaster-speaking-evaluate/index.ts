import { createClient } from "https://esm.sh/@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const responseSchema = {
  type: "OBJECT",
  properties: {
    spoken_text: { type: "STRING" },
    corrected_text: { type: "STRING" },
    overall_confidence: { type: "NUMBER" },
    grammar_score: { type: "INTEGER" },
    pronunciation_score: { type: "INTEGER" },
    intonation_score: { type: "INTEGER", nullable: true },
    fluency_score: { type: "INTEGER" },
    vocabulary_score: { type: "INTEGER" },
    estimated_level: { type: "STRING", enum: ["A1","A2","B1","B2","C1"] },
    placement_confidence: { type: "NUMBER" },
    question_coverage_score: { type: "INTEGER", nullable: true },
    question_coverage_status: { type: "STRING", enum: ["full","partial","none","unclear"] },
    question_coverage_note_uz: { type: "STRING" },
    logical_relevance_score: { type: "INTEGER", nullable: true },
    logical_notes_uz: { type: "STRING" },
    sample_answer: { type: "STRING" },
    retry_prompt: { type: "STRING" },
    intonation_status: { type: "STRING", enum: ["not_available_for_ru"] },
    intonation_notes_uz: { type: "STRING" },
    errors: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          error_key: { type: "STRING" },
          type: { type: "STRING", enum: ["grammar", "pronunciation", "intonation", "fluency", "lexical"] },
          spoken_fragment: { type: "STRING" },
          correction: { type: "STRING" },
          explanation_uz: { type: "STRING" },
          rule: { type: "STRING" },
          severity: { type: "INTEGER" },
          confidence: { type: "NUMBER" }
        },
        required: ["error_key", "type", "spoken_fragment", "correction", "explanation_uz", "rule", "severity", "confidence"]
      }
    },
    pronunciation: {
      type: "OBJECT",
      properties: {
        word_stress: { type: "STRING" },
        sound_clarity: { type: "STRING" },
        pace: { type: "STRING" },
        pauses: { type: "STRING" },
        warmth: { type: "STRING" },
        ik_contour: { type: "STRING", nullable: true },
        confidence: { type: "NUMBER" },
        notes_uz: { type: "STRING" }
      },
      required: ["word_stress", "sound_clarity", "pace", "pauses", "warmth", "ik_contour", "confidence", "notes_uz"]
    },
    intonation: {
      type: "OBJECT",
      properties: {
        contour: { type: "STRING" },
        confidence: { type: "NUMBER" },
        notes_uz: { type: "STRING" }
      },
      required: ["contour", "confidence", "notes_uz"]
    },
    fluency: {
      type: "OBJECT",
      properties: {
        hesitation: { type: "STRING" },
        notes_uz: { type: "STRING" }
      },
      required: ["hesitation", "notes_uz"]
    },
    assessment_status: { type: "STRING", enum: ["assessed", "uncertain", "no_speech"] }
  },
  required: ["spoken_text", "corrected_text", "overall_confidence", "grammar_score", "pronunciation_score", "intonation_score", "fluency_score", "vocabulary_score", "estimated_level", "placement_confidence", "question_coverage_score", "question_coverage_status", "question_coverage_note_uz", "logical_relevance_score", "logical_notes_uz", "sample_answer", "retry_prompt", "intonation_status", "intonation_notes_uz", "errors", "pronunciation", "intonation", "fluency", "assessment_status"]
};

Deno.serve(async (req: Request) => {
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const apiKey = Deno.env.get("GEMINI_API_KEY");
    if (!authHeader || !supabaseUrl || !anonKey) return json({ error: "Avval tizimga kiring." }, 401);
    if (!apiKey) return json({ error: "GEMINI_API_KEY secret topilmadi." }, 500);

    const supabase = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) return json({ error: "Foydalanuvchi sessiyasi haqiqiy emas." }, 401);

    const body = await req.json();
    const audioBase64 = typeof body.audioBase64 === "string" ? body.audioBase64 : "";
    const transcript = String(body.transcript || "").slice(0, 2500);
    const level = ["A1", "A2", "B1", "B2", "C1"].includes(body.level) ? body.level : "A1";
    const placementMode = body.placementMode === true;
    const questionText = String(body.questionText || "").slice(0,1200);
    const dialogueContext = String(body.dialogueContext || "").slice(0,5000);
    if (!audioBase64 || audioBase64.length > 5_500_000) return json({ error: "Audio hajmi bo‘sh yoki juda katta." }, 413);

    const prompt = `Ты — независимый эксперт по оценке русской устной речи узбекоязычного ученика уровня ${level}.
РЕЖИМ ОПРЕДЕЛЕНИЯ УРОВНЯ: ${placementMode ? "Ученик проходит короткое CEFR-собеседование. По слышимой речи оцени наиболее вероятный уровень A1–C1 по грамматике, словарю, связности, самостоятельности и сложности конструкций. Верни estimated_level и placement_confidence 0–1." : "Обычная практика. Верни estimated_level равным текущему уровню и placement_confidence 0."}
ГЛАВНОЕ ПРАВИЛО: audio — единственный источник истины для слов, которые произнёс ученик, и для грамматической оценки. Не заменяй услышанное текстом распознавания. Текст-подсказка ASR: "${transcript}".
ПОСЛЕДНИЙ ВОПРОС ПРЕПОДАВАТЕЛЯ: "${questionText || "Не передан"}".
КОНТЕКСТ ПОСЛЕДНИХ РЕПЛИК: "${dialogueContext || "Не передан"}".
Оцени четыре независимых измерения:
1) ГРАММАТИКА: только услышанная речь. Проверяй падежи, род, число, время и вид глагола, согласование, предлоги, порядок слов. Для каждой реальной ошибки дай spoken_fragment, correction и короткое понятное объяснение на узбекском. Если грамматика неверна, но смысл и ответ по существу верны — явно отметь это в question_coverage_note_uz / logical_notes_uz: не смешивай грамматику с содержанием.
2) ОТВЕТ НА ВОПРОС: сравни смысл услышанного ответа с последним вопросом. question_coverage_status: full, partial, none или unclear. question_coverage_score 0–100: полнота ответа, а не грамматика. Если вопрос просил несколько вещей, проверь каждую.
3) ЛОГИЧЕСКАЯ СВЯЗНОСТЬ: logical_relevance_score 0–100. Оцени соответствие теме, внутреннюю непротиворечивость и отсутствие противоречия предыдущим ответам ученика из контекста. Объясни причину на узбекском. Не объявляй разницу деталей противоречием без достаточных оснований.
4) ИНТОНАЦИЯ: НЕ выставляй оценку и не делай выводов по тексту. В текущей конфигурации нет валидированного движка оценки русской интонации. Верни intonation_score=null, intonation_status="not_available_for_ru", intonation_notes_uz="Rus tilidagi intonatsiya hozirgi xizmat bilan ishonchli baholanmaydi; soxta ball berilmadi.".
Требовательность соответствует уровню ${level}: A1 — простые фразы и базовые вопросы; A2 — kundalik nutq; B1 — связный рассказ; B2 — аргументация; C1 — нюансы и сложные конструкции.
Если аудио шумное, обрезанное, слишком короткое, неразборчивое или confidence <0.78: assessment_status="uncertain" (если речи нет — "no_speech"), НЕ выставляй никакие оценки, верни null для grammar_score, question_coverage_score, logical_relevance_score, vocabulary_score, fluency_score, pronunciation_score, intonation_score; errors=[], попроси повторить ответ. Не выдумывай.
Если ответ ушёл от темы: назови причину, оцени соответствие низко только при уверенном понимании и заполни retry_prompt более простым повтором исходного вопроса.
sample_answer — короткий естественный пример ответа на русском на уровне ${level}, который действительно отвечает на вопрос.
errors — только 1–3 наиболее важных подтверждённых ошибки; severity 1–3, error_key — стабильный ключ правила, explanation_uz — простым узбекским.
Верни только JSON по заданной схеме.`;

    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent", {
      method: "POST",
      headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [
          { text: prompt },
          { inlineData: { mimeType: "audio/wav", data: audioBase64 } }
        ] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema,
          temperature: 0.1
        }
      })
    });

    const result = await response.json();
    if (!response.ok) {
      console.error("Sayra evaluator Gemini error:", response.status, result);
      return json({ error: "Ovoz tahlili vaqtincha bajarilmadi.", details: result?.error?.message || "Gemini API error" }, response.status);
    }
    const raw = result?.candidates?.[0]?.content?.parts?.map((part: any) => part.text || "").join("") || "";
    if (!raw) return json({ error: "Ovoz tahlili bo‘sh javob qaytardi." }, 502);

    let evaluation: any;
    try { evaluation = JSON.parse(raw); }
    catch { return json({ error: "Ovoz tahlili JSON formatini qaytarmadi." }, 502); }

    const confidence = Number(evaluation.overall_confidence || 0);
    evaluation.intonation_score = null;
    evaluation.intonation_status = "not_available_for_ru";
    evaluation.intonation_notes_uz = "Rus tilidagi intonatsiya hozirgi xizmat bilan ishonchli baholanmaydi; soxta ball berilmadi.";
    if (!["full","partial","none","unclear"].includes(evaluation.question_coverage_status)) evaluation.question_coverage_status = "unclear";
    evaluation.question_coverage_score = evaluation.question_coverage_status === "unclear" ? null : Math.max(0,Math.min(100,Number(evaluation.question_coverage_score ?? 0)));
    evaluation.logical_relevance_score = Math.max(0,Math.min(100,Number(evaluation.logical_relevance_score ?? 0)));
    evaluation.sample_answer = String(evaluation.sample_answer || "").slice(0,1000);
    evaluation.retry_prompt = String(evaluation.retry_prompt || questionText || "").slice(0,500);
    if (!["A1","A2","B1","B2","C1"].includes(evaluation.estimated_level)) evaluation.estimated_level = level;
    evaluation.placement_confidence = Math.max(0,Math.min(1,Number(evaluation.placement_confidence || 0)));
    if (!placementMode) { evaluation.estimated_level = level; evaluation.placement_confidence = 0; }
    if (confidence < 0.78 || evaluation.assessment_status === "uncertain" || evaluation.assessment_status === "no_speech") {
      if (evaluation.assessment_status !== "no_speech") evaluation.assessment_status = "uncertain";
      evaluation.grammar_score = null;
      evaluation.vocabulary_score = null;
      evaluation.fluency_score = null;
      evaluation.pronunciation_score = null;
      evaluation.question_coverage_score = null;
      evaluation.logical_relevance_score = null;
      evaluation.question_coverage_status = "unclear";
      evaluation.errors = [];
      evaluation.pronunciation.ik_contour = null;
      if (Number(evaluation.pronunciation.confidence || 0) < 0.85) evaluation.pronunciation.ik_contour = null;
    } else {
      evaluation.errors = (evaluation.errors || []).filter((item: any) => Number(item.confidence || 0) >= 0.78);
      if (Number(evaluation.pronunciation.confidence || 0) < 0.85) evaluation.pronunciation.ik_contour = null;
    }

    return json({ evaluation });
  } catch (error) {
    console.error("Sayra evaluator error:", error);
    return json({ error: "Ovoz tahlilida server xatosi." }, 500);
  }
});