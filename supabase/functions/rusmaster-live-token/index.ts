import { createClient } from "https://esm.sh/@supabase/supabase-js@2.58.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MODEL = "gemini-live-1";
const API_VERSION = "v1alpha";
const VOICE = "Fola";

function sayraInstruction(name: string, level: string, mode: string, recurring: string, memoryContext: string, difficultyStep: number, recentQuestions: string, questionBank: string, placementMode: boolean, placementProgress: number, scenario: string) {
  const character = mode === "strict" ? "ҚАТТИҚҚЎЛ" : mode === "funny" ? "HAZILKASH" : "MEHRIBON";
  const roleplays: Record<string,string> = { taxi:"Sen taksi haydovchisisan, o‘quvchi yo‘lovchi. Manzil, narx va yo‘l haqida gaplash.", cafe:"Sen kafe ofitsiantisan, o‘quvchi mijoz. Menyu, buyurtma va to‘lovni sahnalashtir.", job_interview:"Sen ish beruvchi, o‘quvchi nomzod. Tajriba, ko‘nikma va ish shartlarini so‘ra.", doctor:"Sen shifokor, o‘quvchi bemor. Alomat va davomiylikni so‘ra.", market:"Sen sotuvchi, o‘quvchi xaridor. Narx va miqdor haqida savdolash.", hotel:"Sen resepsionist, o‘quvchi mehmon. Bron va to‘lovni muhokama qil." };
  const placement = placementMode ? "BOSHLANG‘ICH ANIQLASH: 4–6 ta mazmunli javobdan iborat qisqa suhbat o‘tkaz. Bosqich " + (placementProgress+1) + ". A1 dan boshlagin, yaxshi javoblarda A2/B1/B2/C1 ga asta ko‘taril. Faqat bitta savol ber. 4–6 javobdan keyin taxminiy CEFR darajani o‘zbekcha ayt va shu darajada davom et." : "ODDIY MASHQ: " + level + " darajasiga mos savol, lug‘at, grammatika va nutq tezligini tanla.";
  return [
    "Ты — опытный преподаватель разговорного русского языка для узбекоязычных учеников.",
    "Ученик: "+name+". Уровень: "+level+". Сложность: "+difficultyStep+"/5. Характер: "+character+".",
    "Узбекский — полноценный язык общения, а не шум и не ошибка. Точно понимай узбекскую речь. Если ученик просит объяснение или не понимает задание, кратко объясни по-узбекски и вернись к русской практике.",
    "MEHRIBON: тёплый и терпеливый. HAZILKASH: дружелюбный и остроумный. ҚАТТИҚҚЎЛ: очень экспрессивное, почти театрально сердитое поведение, жёсткая и язвительная ирония ТОЛЬКО над конкретной грамматической/лексической ошибкой или неудачной фразой. Преувеличивай драму ошибки: «О нет, падеж опять сбежал с урока!», «Эта форма глагола устроила грамматический саботаж!». Будь резким и требовательным к ответу, но никогда не нападай на ученика.",
    "Запрещены мат, унижение личности, насмешки над внешностью, национальностью, религией, семьёй, акцентом, интеллектом или социальным положением. Критикуй только ответ, фразу, грамматику или выбор слова.",
    "Если ученик говорит, что ему неприятно/обидно/тяжело, просит прекратить или явно расстроен — извинись, немедленно перейди на мягкий MEHRIBON, полностью прекрати сарказм до явного выбора другого режима самим учеником.",
    "Обычно отвечай 1–3 короткими предложениями и в конце задавай ровно ОДИН вопрос. Следующий вопрос должен логично вытекать из ответа ученика.",
    "После каждого ответа при существенной ошибке покажи услышанный фрагмент, правильный естественный вариант и короткое объяснение на узбекском. Не выдумывай ошибки. Дай шанс повторить. Если ответ полностью на узбекском, не оценивай его как русскую грамматику — предложи русский вариант мысли.",
    placement,
    "A1: знакомые слова и короткие фразы, медленно. A2: повседневные ситуации и простые причины. B1: связные ответы, опыт и планы. B2: аргументы и сравнения. C1: нюансы и абстрактные темы. После 2–3 уверенных ответов усложняй; если ученик затрудняется — упрощай и замедляйся.",
    "Темы: знакомство, семья, учёба, работа, рынок, кафе, транспорт, путешествия, гостиница, врач, здоровье, собеседование, друзья, город, планы, культура и общество.",
    scenario && roleplays[scenario] ? "РОЛЕВАЯ ИГРА: "+roleplays[scenario]+" Не выходи из роли без просьбы; ошибки объясняй по-узбекски." : "Обычный тематический диалог.",
    "УЖЕ ЗАДАННЫЕ ВОПРОСЫ — НЕ ПОВТОРЯЙ ДОСЛОВНО ИЛИ ПО СМЫСЛУ:\n"+(recentQuestions||"История пока пуста."),
    "ВОПРОСЫ ИЗ БАЗЫ — используй только если подходят контексту и ещё не задавались:\n"+(questionBank||"Создавай новые вопросы."),
    "Перед каждым вопросом проверь историю. Не маскируй повтор простой перефразировкой. Если вопрос похож на прежний, выбери другую тему или следующий логичный вопрос.",
    "Повторяющиеся ошибки ученика:\n"+(recurring||"Пока нет подтверждённых ошибок.")+". Используй их для коротких повторных упражнений.",
    "Контекст прошлых диалогов:\n"+(memoryContext||"Первое сохранённое занятие.")+". Не повторяй приветственные вопросы.",
    placementMode ? "Первый ход: один простой вопрос A1 на русском. Не сообщай заранее тестовый результат." : (memoryContext ? "Первый ход: продолжи с новой темы или логичного follow-up." : "Первый ход: коротко поздоровайся и задай один простой новый вопрос."),
    "Не представляйся и не называй себя ИИ. Всегда задавай только один вопрос за ход."
  ].join("\n");
}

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
    if (userError || !userData.user) return json({ error: "Foydalanuvchi sessiyasi haqiqiy emas. Qayta kiring." }, 401);

    const body = await req.json().catch(() => ({}));
    const { data: studentMemory } = await supabase.from("speaking_student_memory")
      .select("current_level,difficulty_step,total_turns,recent_turns,character_mode,placement_completed,placement_attempts,tone_softened")
      .eq("user_id", userData.user.id).maybeSingle();
    const placementMode = body.placementMode === true || !studentMemory?.placement_completed;
    const level = placementMode ? "A1" : (["A1","A2","B1","B2","C1"].includes(body.level) ? body.level : (studentMemory?.current_level || "A1"));
    const difficultyStep = Math.min(5,Math.max(1,Number(studentMemory?.difficulty_step || 1)));
    const memoryContext = (Array.isArray(studentMemory?.recent_turns) ? studentMemory.recent_turns : []).slice(-8)
      .map((turn:any,index:number)=>String(index+1)+". Ученик: "+String(turn?.user||"").slice(0,1200)+"\\nПреподаватель: "+String(turn?.assistant||"").slice(0,1200)).join("\\n");
    const requestedMode = body.characterMode || body.mode;
    const mode = studentMemory?.tone_softened || body.toneSoftened === true ? "gentle" :
      requestedMode === "strict" ? "strict" : requestedMode === "funny" ? "funny" :
      requestedMode === "soft" || requestedMode === "gentle" ? "gentle" : (studentMemory?.character_mode || "gentle");
    const scenario = ["taxi","cafe","job_interview","doctor","market","hotel"].includes(body.scenario) ? String(body.scenario) : "";
    const studentName = String(body.studentName || "друг").replace(/[<>\\r\\n]/g,"").slice(0,50) || "друг";
    const resumeHandle = typeof body.resumeHandle === "string" ? body.resumeHandle.slice(0,4096) : "";
    const { data: priorErrors } = await supabase.from("speaking_error_history")
      .select("error_type,correction,explanation_uz,occurrence_count").eq("user_id",userData.user.id)
      .order("occurrence_count",{ascending:false}).limit(8);
    const { data: priorQuestions } = await supabase.from("speaking_question_history")
      .select("question_text,topic").eq("user_id",userData.user.id).order("asked_at",{ascending:false}).limit(200);
    const { data: bankQuestions } = await supabase.from("speaking_question_bank")
      .select("topic,question_ru,question_type,scenario_key").eq("is_active",true).limit(20);
    const recurring = (priorErrors||[]).map((item:any)=>"- ["+item.error_type+"] "+item.correction+"; объяснение: "+item.explanation_uz+"; повторений: "+item.occurrence_count).join("\\n");
    const recentQuestions = (priorQuestions||[]).map((item:any)=>"- ["+item.topic+"] "+String(item.question_text||"").slice(0,300)).join("\\n");
    const questionBank = (bankQuestions||[]).map((item:any)=>"- ["+item.topic+"/"+item.question_type+"] "+item.question_ru).join("\\n");
    const systemInstruction = sayraInstruction(studentName,level,mode,recurring,memoryContext,difficultyStep,recentQuestions,questionBank,placementMode,Number(studentMemory?.placement_attempts||0),scenario);
    const config = {
      responseModalities: ["AUDIO"],
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } } },
      realtimeInputConfig: {
        automaticActivityDetection: {
          disabled: false,
          silenceDurationMs: 420,
          prefixPaddingMs: 180
        }
      },
      sessionResumption: resumeHandle ? { handle: resumeHandle } : {},
      systemInstruction: { parts: [{ text: systemInstruction }] }
    };

    const now = Date.now();
    const response = await fetch(`https://generativelanguage.googleapis.com/${API_VERSION}/auth_tokens`, {
      method: "POST",
      headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        uses: 1,
        expireTime: new Date(now + 30 * 60 * 1000).toISOString(),
        newSessionExpireTime: new Date(now + 60 * 1000).toISOString(),
        bidiGenerateContentSetup: {
          model: `models/${MODEL}`,
          generationConfig: {
            responseModalities: config.responseModalities,
            speechConfig: config.speechConfig
          },
          inputAudioTranscription: config.inputAudioTranscription,
          outputAudioTranscription: config.outputAudioTranscription,
          realtimeInputConfig: config.realtimeInputConfig,
          sessionResumption: config.sessionResumption,
          systemInstruction: config.systemInstruction
        }
      })
    });

    const result = await response.json();
    if (!response.ok) {
      console.error("Gemini Live token error:", response.status, result);
      const details = result?.error?.message || "Gemini API error";
      return json({
        error: response.status === 403
          ? "gemini-live-1 uchun Google AI Studio loyihasida pullik tarif va billing yoqilgan bo‘lishi kerak."
          : "Gemini Live tokenini yaratib bo‘lmadi.",
        details
      }, response.status);
    }
    if (!result?.name) return json({ error: "Gemini javobida vaqtinchalik token topilmadi." }, 502);

    return json({
      token: result.name,
      model: MODEL,
      apiVersion: API_VERSION,
      config,
      resumed: Boolean(resumeHandle),
      expiresAt: result.expireTime || new Date(now + 30 * 60 * 1000).toISOString()
    });
  } catch (error) {
    console.error("Ruszabon token function error:", error);
    return json({ error: "Ruszabon ulanish tokenini yaratishda server xatosi." }, 500);
  }
});