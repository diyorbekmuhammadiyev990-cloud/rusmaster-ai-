import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const secretKeysRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
const SUPABASE_SECRET_KEY = secretKeysRaw
  ? (JSON.parse(secretKeysRaw).default ?? "")
  : (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

function json(data: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: corsHeaders });
}

function normalizePhone(value: string) {
  let digits = String(value || "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 9) digits = "998" + digits;
  if (digits.length < 9 || digits.length > 15) return null;
  return "+" + digits;
}

function hexToBytes(value: string) {
  if (!/^[a-f0-9]{64}$/i.test(value)) return null;
  const bytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) bytes[i] = parseInt(value.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

async function validateTelegramInitData(raw: string) {
  if (!BOT_TOKEN) throw new Error("TELEGRAM_BOT_TOKEN_MISSING");
  if (!raw || raw.length > 16384) throw new Error("INIT_DATA_MISSING");

  const params = new URLSearchParams(raw);
  const suppliedHash = params.get("hash") ?? "";
  const suppliedBytes = hexToBytes(suppliedHash);
  if (!suppliedBytes) throw new Error("INIT_DATA_HASH_MISSING");

  const entries = Array.from(params.entries())
    .filter(([key]) => key !== "hash" && key !== "signature")
    .sort(([a], [b]) => a.localeCompare(b));
  const checkString = entries.map(([key, value]) => key + "=" + value).join("\n");

  const encoder = new TextEncoder();
  const secretKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode("WebAppData"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const secret = await crypto.subtle.sign("HMAC", secretKey, encoder.encode(BOT_TOKEN));
  const signingKey = await crypto.subtle.importKey(
    "raw",
    secret,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const expected = new Uint8Array(await crypto.subtle.sign("HMAC", signingKey, encoder.encode(checkString)));

  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected[i] ^ suppliedBytes[i];
  if (diff !== 0) throw new Error("INIT_DATA_SIGNATURE_INVALID");

  const authDate = Number(params.get("auth_date"));
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(authDate) || authDate <= 0 || authDate > now + 60 || now - authDate > 3600) {
    throw new Error("INIT_DATA_EXPIRED");
  }

  let user: any;
  try {
    user = JSON.parse(params.get("user") ?? "null");
  } catch (_) {
    throw new Error("INIT_DATA_USER_INVALID");
  }
  if (!user || !Number.isSafeInteger(Number(user.id)) || Number(user.id) <= 0) {
    throw new Error("INIT_DATA_USER_INVALID");
  }

  return {
    id: Number(user.id),
    first_name: String(user.first_name ?? "").slice(0, 80),
    last_name: String(user.last_name ?? "").slice(0, 80),
    username: String(user.username ?? "").slice(0, 64),
  };
}

async function request(path: string, init: RequestInit = {}, auth = "rest") {
  const url = auth === "auth" ? SUPABASE_URL + "/auth/v1/" + path : SUPABASE_URL + "/rest/v1/" + path;
  const response = await fetch(url, {
    ...init,
    headers: {
      apikey: SUPABASE_SECRET_KEY,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const bodyText = await response.text();
  let body: any = null;
  try { body = bodyText ? JSON.parse(bodyText) : null; } catch (_) { body = bodyText; }
  if (!response.ok) {
    const error = new Error((body && (body.msg || body.message || body.error_description || body.error)) || "SUPABASE_REQUEST_FAILED");
    (error as any).status = response.status;
    throw error;
  }
  return body;
}

async function ensureTelegramRow(user: any) {
  await request("telegram_bot_users?on_conflict=telegram_user_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      telegram_user_id: user.id,
      chat_id: user.id,
      username: user.username || null,
      first_name: user.first_name || null,
      last_name: user.last_name || null,
    }),
  });
}

async function getTelegramRow(telegramId: number) {
  const rows = await request(
    "telegram_bot_users?telegram_user_id=eq." + telegramId +
    "&select=telegram_user_id,app_user_id,shared_phone,contact_shared_at&limit=1",
  );
  return Array.isArray(rows) ? rows[0] ?? null : null;
}

async function findProfileByPhone(phone: string) {
  const id = await request("rpc/rm_find_profile_by_phone", {
    method: "POST",
    body: JSON.stringify({ p_phone: phone }),
  });
  return typeof id === "string" ? id : null;
}

async function findTelegramAuthUser(telegramId: number) {
  const id = await request("rpc/rm_find_telegram_auth_user", {
    method: "POST",
    body: JSON.stringify({ p_telegram_user_id: telegramId }),
  });
  return typeof id === "string" ? id : null;
}

async function getAuthUser(userId: string) {
  return await request("admin/users/" + encodeURIComponent(userId), {}, "auth");
}

async function generateMagicToken(email: string) {
  const result = await request("admin/generate_link", {
    method: "POST",
    body: JSON.stringify({ type: "magiclink", email }),
  }, "auth");
  const tokenHash = result?.properties?.hashed_token ?? result?.hashed_token;
  if (!tokenHash) throw new Error("MAGIC_LINK_TOKEN_MISSING");
  return tokenHash as string;
}

async function issueSession(userId: string) {
  const result = await getAuthUser(userId);
  const user = result?.user ?? result;
  if (!user?.email) throw new Error("AUTH_USER_NOT_FOUND");
  const tokenHash = await generateMagicToken(user.email);
  return { token_hash: tokenHash, email: user.email };
}

async function updateProfile(userId: string, values: Record<string, unknown>) {
  await request("profiles?id=eq." + encodeURIComponent(userId), {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify(values),
  });
}

async function linkTelegramUser(telegramUser: any, appUserId: string, sharedPhone?: string | null) {
  const mapping = await getTelegramRow(telegramUser.id);
  if (mapping?.app_user_id && mapping.app_user_id !== appUserId) {
    throw new Error("TELEGRAM_ALREADY_LINKED");
  }

  const otherLinks = await request(
    "telegram_bot_users?app_user_id=eq." + encodeURIComponent(appUserId) +
    "&select=telegram_user_id&limit=1",
  );
  if (Array.isArray(otherLinks) && otherLinks.some((row: any) => Number(row.telegram_user_id) !== telegramUser.id)) {
    throw new Error("ACCOUNT_ALREADY_LINKED");
  }

  await ensureTelegramRow(telegramUser);
  await request("telegram_bot_users?telegram_user_id=eq." + telegramUser.id, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      app_user_id: appUserId,
      linked_at: new Date().toISOString(),
      ...(sharedPhone ? { shared_phone: sharedPhone } : {}),
    }),
  });
}

function validatePreferences(body: any) {
  const name = String(body.name ?? "").trim().replace(/\s+/g, " ");
  const goal = String(body.learning_goal ?? "");
  const level = String(body.current_level ?? "");
  const minutes = Number(body.daily_minutes);
  if (name.length < 2 || name.length > 80) throw new Error("NAME_INVALID");
  if (!["work", "study", "travel", "communication"].includes(goal)) throw new Error("GOAL_INVALID");
  if (!["unknown", "A1", "A2", "B1", "B2", "C1"].includes(level)) throw new Error("LEVEL_INVALID");
  if (![5, 10, 15].includes(minutes)) throw new Error("DAILY_MINUTES_INVALID");
  if (body.privacy_accepted !== true) throw new Error("PRIVACY_REQUIRED");
  return { name, goal, level, minutes };
}

async function createOrFindTelegramUser(telegramUser: any, values: any, phone: string | null) {
  let userId: string | null = null;
  if (phone) userId = await findProfileByPhone(phone);

  if (userId) {
    await linkTelegramUser(telegramUser, userId, phone);
    await updateProfile(userId, {
      display_name: values.name,
      learning_goal: values.goal,
      current_level: values.level,
      daily_minutes: values.minutes,
      privacy_accepted_at: new Date().toISOString(),
    });
    return userId;
  }

  const existingId = await findTelegramAuthUser(telegramUser.id);
  if (existingId) {
    await linkTelegramUser(telegramUser, existingId, phone);
    await updateProfile(existingId, {
      display_name: values.name,
      ...(phone ? { phone } : {}),
      learning_goal: values.goal,
      current_level: values.level,
      daily_minutes: values.minutes,
      privacy_accepted_at: new Date().toISOString(),
    });
    return existingId;
  }

  const email = "tg-" + telegramUser.id + "@accounts.ruszabon.app";
  const passwordBytes = crypto.getRandomValues(new Uint8Array(48));
  const password = Array.from(passwordBytes, (b) => b.toString(16).padStart(2, "0")).join("");
  let created: any;
  try {
    created = await request("admin/users", {
      method: "POST",
      body: JSON.stringify({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: values.name,
          phone: phone ?? "",
          signup_source: "telegram",
          telegram_user_id: String(telegramUser.id),
          learning_goal: values.goal,
          current_level: values.level,
          daily_minutes: String(values.minutes),
          privacy_accepted: true,
        },
        app_metadata: {
          provider: "telegram",
          providers: ["telegram"],
          telegram_user_id: String(telegramUser.id),
        },
      }),
    }, "auth");
  } catch (createError) {
    // A parallel request may have created this deterministic Telegram account first.
    const racedUserId = await findTelegramAuthUser(telegramUser.id);
    if (!racedUserId) throw createError;
    await updateProfile(racedUserId, {
      display_name: values.name,
      ...(phone ? { phone } : {}),
      learning_goal: values.goal,
      current_level: values.level,
      daily_minutes: values.minutes,
      privacy_accepted_at: new Date().toISOString(),
    });
    await linkTelegramUser(telegramUser, racedUserId, phone);
    return racedUserId;
  }

  const createdUser = created?.user ?? created;
  if (!createdUser?.id) throw new Error("TELEGRAM_ACCOUNT_CREATE_FAILED");

  await updateProfile(createdUser.id, {
    display_name: values.name,
    ...(phone ? { phone } : {}),
    learning_goal: values.goal,
    current_level: values.level,
    daily_minutes: values.minutes,
    privacy_accepted_at: new Date().toISOString(),
  });
  await linkTelegramUser(telegramUser, createdUser.id, phone);
  return createdUser.id as string;
}

async function handleSession(telegramUser: any) {
  await ensureTelegramRow(telegramUser);
  let mapping = await getTelegramRow(telegramUser.id);

  if (!mapping?.app_user_id && mapping?.shared_phone) {
    const matchedId = await findProfileByPhone(mapping.shared_phone);
    if (matchedId) {
      await linkTelegramUser(telegramUser, matchedId, mapping.shared_phone);
      mapping = await getTelegramRow(telegramUser.id);
    }
  }

  let userId = mapping?.app_user_id ?? null;
  if (!userId) userId = await findTelegramAuthUser(telegramUser.id);
  if (!userId) {
    return { linked: false, needs_registration: true, telegram_user: telegramUser };
  }

  await linkTelegramUser(telegramUser, userId, mapping?.shared_phone ?? null);
  const session = await issueSession(userId);
  return { linked: true, needs_registration: false, telegram_user: telegramUser, ...session };
}

async function linkCurrentSession(req: Request, telegramUser: any) {
  const authorization = req.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ")) throw new Error("AUTH_SESSION_REQUIRED");
  const userResponse = await fetch(SUPABASE_URL + "/auth/v1/user", {
    headers: { apikey: SUPABASE_SECRET_KEY, authorization },
  });
  if (!userResponse.ok) throw new Error("AUTH_SESSION_INVALID");
  const user = await userResponse.json();
  await linkTelegramUser(telegramUser, user.id, null);
  return { linked: true, app_user_id: user.id };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (!BOT_TOKEN || !SUPABASE_URL || !SUPABASE_SECRET_KEY) {
    return json({ error: "Server Telegram sozlamalari to‘liq emas." }, 503);
  }

  try {
    const body = await req.json();
    const telegramUser = await validateTelegramInitData(String(body.initData ?? ""));
    await ensureTelegramRow(telegramUser);

    if (body.action === "session") {
      return json(await handleSession(telegramUser));
    }

    if (body.action === "link_session") {
      return json(await linkCurrentSession(req, telegramUser));
    }

    if (body.action === "bootstrap") {
      const values = validatePreferences(body);
      const contactShared = body.contact_shared === true;
      const mapping = await getTelegramRow(telegramUser.id);
      const sharedPhone = normalizePhone(String(mapping?.shared_phone ?? ""));

      if (contactShared && !sharedPhone) {
        return json({ error: "CONTACT_PENDING", message: "Telegram kontaktini hali qabul qilmadik." }, 409);
      }

      const userId = await createOrFindTelegramUser(telegramUser, values, sharedPhone);
      const session = await issueSession(userId);
      return json({ linked: true, ...session });
    }

    return json({ error: "Noto‘g‘ri so‘rov." }, 400);
  } catch (error) {
    const message = String((error as Error)?.message ?? error);
    console.error("Ruszabon Telegram auth error:", message);
    const known: Record<string, string> = {
      TELEGRAM_BOT_TOKEN_MISSING: "Telegram server sozlamasi topilmadi.",
      INIT_DATA_MISSING: "Telegram ma’lumoti topilmadi. Ilovani Telegram ichidan qayta oching.",
      INIT_DATA_HASH_MISSING: "Telegram tasdiqlash ma’lumoti noto‘g‘ri.",
      INIT_DATA_SIGNATURE_INVALID: "Telegram ma’lumoti tasdiqlanmadi. Ilovani qayta oching.",
      INIT_DATA_EXPIRED: "Telegram sessiyasi eskirgan. Ilovani qayta oching.",
      INIT_DATA_USER_INVALID: "Telegram foydalanuvchisi aniqlanmadi.",
      NAME_INVALID: "Ismni to‘liq kiriting.",
      GOAL_INVALID: "O‘rganish maqsadini tanlang.",
      LEVEL_INVALID: "Rus tili darajasini tanlang.",
      DAILY_MINUTES_INVALID: "Kunlik vaqtni tanlang.",
      PRIVACY_REQUIRED: "Davom etish uchun maxfiylik siyosatiga rozilik bering.",
      TELEGRAM_ALREADY_LINKED: "Bu Telegram akkaunti boshqa Ruszabon hisobiga bog‘langan.",
      ACCOUNT_ALREADY_LINKED: "Bu Ruszabon hisobiga boshqa Telegram akkaunti bog‘langan.",
      AUTH_SESSION_REQUIRED: "Mavjud hisobingizga avval kiring.",
      AUTH_SESSION_INVALID: "Hisob sessiyasi tasdiqlanmadi. Qayta kiring.",
      AUTH_USER_NOT_FOUND: "RusZabon hisobini topib bo‘lmadi.",
      MAGIC_LINK_TOKEN_MISSING: "Xavfsiz kirish havolasini yaratib bo‘lmadi.",
      TELEGRAM_ACCOUNT_CREATE_FAILED: "Yangi hisobni yaratib bo‘lmadi.",
      PHONE_NOT_UNIQUE: "Bu telefon raqami bir nechta hisobda uchraydi. Yordam xizmatiga murojaat qiling.",
    };
    if (message === "CONTACT_PENDING") {
      return json({ error: "CONTACT_PENDING", message: "Telegram telefon raqamini yuborishini kutyapmiz. Birozdan keyin qayta urinib ko‘ring." }, 409);
    }
    if (message.includes("PHONE_NOT_UNIQUE")) {
      return json({ error: "PHONE_NOT_UNIQUE", message: known.PHONE_NOT_UNIQUE }, 409);
    }
    if (message.includes("TELEGRAM_ALREADY_LINKED") || message.includes("ACCOUNT_ALREADY_LINKED")) {
      return json({ error: message, message: known[message] }, 409);
    }
    return json({ error: message, message: known[message] ?? "Ro‘yxatdan o‘tishda xatolik yuz berdi. Qayta urinib ko‘ring." }, 400);
  }
});
