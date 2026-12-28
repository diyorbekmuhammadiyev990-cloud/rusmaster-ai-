import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const WEBHOOK_SECRET = Deno.env.get("TELEGRAM_WEBHOOK_SECRET") ?? "";
const SETUP_KEY = Deno.env.get("TELEGRAM_SETUP_KEY") ?? "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const secretKeysRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
const SUPABASE_SECRET_KEY = secretKeysRaw
  ? (JSON.parse(secretKeysRaw).default ?? "")
  : (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
const APP_URL = "https://diyorbekmuhammadiyev990-cloud.github.io/rusmaster-ai-/";

async function telegram(method: string, body: Record<string, unknown>) {
  const response = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok || !result.ok) {
    console.error("Telegram API error", result);
    throw new Error(result.description ?? "Telegram API request failed");
  }
  return result;
}

async function rest(path: string, init: RequestInit = {}) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SUPABASE_SECRET_KEY,
      authorization: `Bearer ${SUPABASE_SECRET_KEY}`,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  if (!response.ok) {
    const detail = await response.text();
    console.error("Supabase REST error", response.status, detail);
    throw new Error("Supabase database request failed");
  }
  return response;
}

function normalizeSharedPhone(raw: string) {
  let digits = String(raw || "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 9) digits = "998" + digits;
  if (digits.length < 9 || digits.length > 15) return null;
  return "+" + digits;
}

async function trackUser(message: any, isStart: boolean) {
  await rest("rpc/track_telegram_bot_user", {
    method: "POST",
    body: JSON.stringify({
      p_telegram_user_id: message.from.id,
      p_chat_id: message.chat.id,
      p_username: message.from.username ?? null,
      p_first_name: message.from.first_name ?? null,
      p_last_name: message.from.last_name ?? null,
      p_is_start: isStart,
    }),
  });
}

async function createLinkForAuthenticatedUser(req: Request) {
  const authorization = req.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) {
    return Response.json({ error: "Akkauntga qayta kiring." }, { status: 401 });
  }
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY || !BOT_TOKEN) {
    return Response.json({ error: "Bot yoki server sozlamalari to‘liq emas." }, { status: 500 });
  }

  const authResponse = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: {
      apikey: SUPABASE_SECRET_KEY,
      authorization,
    },
  });
  if (!authResponse.ok) {
    return Response.json({ error: "Foydalanuvchi sessiyasi tasdiqlanmadi." }, { status: 401 });
  }
  const user = await authResponse.json();

  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const token = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  const tokenHash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  await rest("telegram_link_tokens", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      app_user_id: user.id,
      token_hash: tokenHash,
      expires_at: expiresAt,
    }),
  });

  const me = await telegram("getMe", {});
  const username = me.result?.username;
  if (!username) throw new Error("Telegram bot username aniqlanmadi.");

  return Response.json({
    ok: true,
    botUrl: `https://t.me/${username}?start=link_${token}`,
    expiresAt,
  });
}

async function getLinkStatusForAuthenticatedUser(req: Request) {
  const authorization = req.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) {
    return Response.json({ error: "Akkauntga qayta kiring." }, { status: 401 });
  }
  const authResponse = await fetch(SUPABASE_URL + "/auth/v1/user", {
    headers: { apikey: SUPABASE_SECRET_KEY, authorization },
  });
  if (!authResponse.ok) {
    return Response.json({ error: "Foydalanuvchi sessiyasi tasdiqlanmadi." }, { status: 401 });
  }
  const user = await authResponse.json();
  const response = await rest("telegram_bot_users?app_user_id=eq." + encodeURIComponent(user.id) + "&select=notifications_enabled,linked_at&limit=1");
  const rows = await response.json();
  const row = Array.isArray(rows) ? rows[0] : null;
  return Response.json({ ok: true, linked: Boolean(row), notificationsEnabled: Boolean(row?.notifications_enabled), linkedAt: row?.linked_at ?? null });
}
async function sendWelcome(chatId: number) {
  const welcomeText = `🇷🇺 <b>Ruszabon’ga xush kelibsiz!</b>

Rus tilini o‘rganish sayohatingiz shu yerdan boshlanadi! 🚀

📚 A1 dan C1 gacha tizimli darslar
🗣 AI Speaking bilan suhbat
📖 Interaktiv lug‘at
🎮 Qiziqarli o‘yinlar
🎬 Kino orqali o‘rganish

Tayyor bo‘lsangiz, boshlaymiz! 👇`;
  await telegram("sendMessage", {
    chat_id: chatId,
    text: welcomeText,
    parse_mode: "HTML",
    reply_markup: {
      inline_keyboard: [[{ text: "🚀 Ruszabon’ni ochish", web_app: { url: APP_URL } }]],
    },
  });
}

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);

  if (req.method === "GET" && url.pathname.endsWith("/setup")) {
    if (!SETUP_KEY || url.searchParams.get("key") !== SETUP_KEY) {
      return new Response("Forbidden", { status: 403 });
    }
    if (!BOT_TOKEN || !WEBHOOK_SECRET) {
      return Response.json({ ok: false, error: "Required secrets are missing." }, { status: 500 });
    }
    const webhookUrl = `${SUPABASE_URL}/functions/v1/rusling-telegram-bot`;
    const result = await telegram("setWebhook", {
      url: webhookUrl,
      secret_token: WEBHOOK_SECRET,
      allowed_updates: ["message"],
      drop_pending_updates: true,
    });
    return Response.json({ ok: true, webhook: result });
  }

  if (req.method === "POST") {
    let payload: any = {};
    try { payload = await req.clone().json(); } catch (_) {}
    if (payload?.action === "create_link") {
      try {
        return await createLinkForAuthenticatedUser(req);
      } catch (error) {
        console.error("Telegram link creation failed", error);
        return Response.json({ error: "Telegram bog‘lash havolasini yaratib bo‘lmadi." }, { status: 500 });
      }
    }
    if (payload?.action === "get_link_status") {
      try {
        return await getLinkStatusForAuthenticatedUser(req);
      } catch (error) {
        console.error("Telegram link status failed", error);
        return Response.json({ error: "Telegram holatini tekshirib bo‘lmadi." }, { status: 500 });
      }
    }
  }

  if (req.method !== "POST") {
    return Response.json({ ok: true, service: "Ruszabon Telegram bot" });
  }

  if (!WEBHOOK_SECRET || req.headers.get("x-telegram-bot-api-secret-token") !== WEBHOOK_SECRET) {
    return new Response("Forbidden", { status: 403 });
  }

  const update = await req.json();
  const message = update?.message;
  const text = message?.text;
  const chatId = message?.chat?.id;
  const isPrivateChat = message?.chat?.type === "private";
  const isStart = typeof text === "string" && (text === "/start" || text.startsWith("/start "));

  if (!isPrivateChat || !message?.from?.id || !chatId) {
    return Response.json({ ok: true });
  }

  await trackUser(message, isStart);

  // Telegram Mini App requestContact: phone arrives here only after the user approves it.
  if (message.contact) {
    const contact = message.contact;
    if (!contact.user_id || Number(contact.user_id) !== Number(message.from.id)) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "Xavfsizlik uchun faqat o‘zingizning telefon raqamingizni ulashing.",
      });
      return Response.json({ ok: true });
    }
    const sharedPhone = normalizeSharedPhone(contact.phone_number ?? "");
    if (!sharedPhone) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "Telefon raqamini aniqlab bo‘lmadi. Ruszabon ilovasida qayta urinib ko‘ring.",
      });
      return Response.json({ ok: true });
    }
    await rest("telegram_bot_users?telegram_user_id=eq." + message.from.id, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        shared_phone: sharedPhone,
        contact_shared_at: new Date().toISOString(),
      }),
    });
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "✅ Telefon raqamingiz roziligingiz bilan qabul qilindi. Ruszabon ilovasiga qaytishingiz mumkin.",
    });
    return Response.json({ ok: true });
  }

  // A user who presses /start is automatically enrolled in periodic motivation messages.
  if (isStart) {
    await rest(`telegram_bot_users?telegram_user_id=eq.${message.from.id}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        notifications_enabled: true,
        last_nudge_at: null,
        last_nudge_type: null,
      }),
    });
  }

  if (typeof text === "string" && text.startsWith("/start link_")) {
    const token = text.slice("/start link_".length).trim();
    if (!/^[a-f0-9]{48}$/.test(token)) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "Bog‘lash havolasi noto‘g‘ri. Ruszabon ilovasidan yangi havola yarating.",
      });
      return Response.json({ ok: true });
    }
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    const tokenHash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    const result = await rest("rpc/consume_telegram_link_token", {
      method: "POST",
      body: JSON.stringify({
        p_token_hash: tokenHash,
        p_telegram_user_id: message.from.id,
      }),
    });
    const linked = await result.json();
    if (linked === true) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "✅ <b>Ruszabon akkauntingiz muvaffaqiyatli bog‘landi!</b>\n\nMotivatsion xabarlar yoqildi. Faolligingizga qarab sizga foydali eslatmalar yuboramiz. Xabarlarni to‘xtatish uchun /stop buyrug‘ini yuboring.",
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [[{ text: "🚀 Ruszabon’ni ochish", web_app: { url: APP_URL } }]],
        },
      });
    } else {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: "⚠️ Havola eskirgan yoki boshqa Telegram akkauntiga bog‘langan. Ruszabon ilovasidan yangi havola yarating.",
      });
    }
    return Response.json({ ok: true });
  }

  if (text === "/stop") {
    await rest(`telegram_bot_users?telegram_user_id=eq.${message.from.id}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ notifications_enabled: false }),
    });
    await telegram("sendMessage", {
      chat_id: chatId,
      text: "🔕 Motivatsion xabarlar to‘xtatildi. Istalgan payt Ruszabon ilovasida qayta yoqishingiz mumkin.",
    });
    return Response.json({ ok: true });
  }

  if (text === "/start" || (typeof text === "string" && text.startsWith("/start "))) {
    await sendWelcome(chatId);
  }

  return Response.json({ ok: true });
});