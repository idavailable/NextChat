// Cloudflare Pages Advanced Mode Worker（静态导出 out/ 里的同源 API 层）
// 1. /api/config      —— 告诉前端服务端已配置好，无需用户填 Key
// 2. /api/deepseek/*  —— 代理 DeepSeek，注入 Pages 环境变量 DEEPSEEK_API_KEY
// 3. /api/upstash/*   —— 代理 Upstash Redis（endpoint/token 由 Pages 环境变量注入）
// 4. 其余请求交给静态资源 ASSETS

const DEEPSEEK_BASE_URL = "https://api.deepseek.com/v1";
// 前端把访问码拼成 "nk-<code>" 放进 Authorization: Bearer，见 app/client/api.ts
const ACCESS_CODE_PREFIX = "nk-";

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders,
    },
  });
}

// 环境变量 ACCESS_CODE 存在时开启访问码校验
function readAccessCode(request) {
  const auth = request.headers.get("authorization") || "";
  const matched = /^Bearer\s+(.+)$/i.exec(auth.trim());
  if (!matched) return "";
  const token = matched[1].trim();
  return token.startsWith(ACCESS_CODE_PREFIX)
    ? token.slice(ACCESS_CODE_PREFIX.length)
    : token;
}

// 容错：ACCESS_CODE 里带不带 "nk-" 前缀都能匹配（避免换密钥时把老密码锁死）
function checkAccessCode(request, env) {
  const expected = (env && env.ACCESS_CODE) || "";
  const provided = readAccessCode(request);
  if (!provided) return false;
  return provided === expected || ACCESS_CODE_PREFIX + provided === expected;
}

// —— 人机验证 + 短期令牌（TURNSTILE_* 与 TOKEN_SECRET 都配置后才启用）——
const ACCESS_TOKEN_TTL = 12 * 60 * 60; // 令牌有效期 12 小时

function base64Url(bytes) {
  const arr = new Uint8Array(bytes);
  let raw = "";
  for (let i = 0; i < arr.length; i++) raw += String.fromCharCode(arr[i]);
  return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmacSign(secret, payload) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payload),
  );
  return base64Url(sig);
}

async function issueAccessToken(env) {
  const exp = Math.floor(Date.now() / 1000) + ACCESS_TOKEN_TTL;
  const payload = "v1." + exp;
  return { token: payload + "." + (await hmacSign(env.TOKEN_SECRET, payload)), exp };
}

async function verifyAccessToken(token, env) {
  if (!token || !env.TOKEN_SECRET) return false;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return false;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || exp * 1000 < Date.now()) return false;
  const expected = await hmacSign(env.TOKEN_SECRET, "v1." + parts[1]);
  if (expected.length !== parts[2].length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ parts[2].charCodeAt(i);
  }
  return diff === 0;
}

async function verifyTurnstile(env, response, ip) {
  if (!env.TURNSTILE_SECRET || !response) return false;
  const form = new FormData();
  form.set("secret", env.TURNSTILE_SECRET);
  form.set("response", response);
  if (ip && ip !== "unknown") form.set("remoteip", ip);
  try {
    const res = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      { method: "POST", body: form },
    );
    const data = await res.json();
    return Boolean(data && data.success);
  } catch (e) {
    return false;
  }
}

// 用访问码 + 人机验证换一张 12 小时令牌
async function handleToken(request, env) {
  if (request.method === "OPTIONS") return json({ body: "OK" });
  if (request.method.toUpperCase() !== "POST") {
    return json({ error: true, message: "method not allowed" }, 405);
  }
  if (!env.TOKEN_SECRET || !env.TURNSTILE_SECRET) {
    return json({ error: true, message: "服务端未开启人机验证" }, 503);
  }

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return json({ error: true, message: "invalid json" }, 400);
  }

  const code = String((body && body.code) || "").trim();
  const expected = (env.ACCESS_CODE || "").trim();
  if (!expected || (code !== expected && ACCESS_CODE_PREFIX + code !== expected)) {
    return json({ error: true, message: "访问密码错误" }, 401);
  }

  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  if (!(await verifyTurnstile(env, body && body.turnstile, ip))) {
    console.log(
      "DS_BLOCK " +
        JSON.stringify({ t: new Date().toISOString(), ip, status: 403, reason: "turnstile" }),
    );
    return json({ error: true, message: "人机验证未通过，请重试" }, 403);
  }

  return json(await issueAccessToken(env));
}

// —— 全局日预算（绑定 D1 为 BUDGET 后生效，SQL 自增是原子的）——
async function bumpDailyBudget(env) {
  if (!env.BUDGET) return 0;
  const limit = Number(env.BUDGET_DAILY_REQUESTS || 800);
  // 按北京时间切日
  const day = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  try {
    const row = await env.BUDGET.prepare(
      "INSERT INTO budget (day, used) VALUES (?1, 1) ON CONFLICT(day) DO UPDATE SET used = used + 1 RETURNING used",
    )
      .bind(day)
      .first();
    const used = Number(row && row.used) || 0;
    return used > limit ? used : 0;
  } catch (e) {
    return 0; // 预算表异常时放行，避免整站不可用
  }
}

// —— 防滥用闸门参数（按需调整）——
// 只放行前端实际用到的两个模型
const ALLOWED_MODELS = new Set(["deepseek-flash", "deepseek-v4-pro"]);
// 只透传这些字段，其余（n / logprobs / tools 等）一律丢弃
const ALLOWED_BODY_KEYS = new Set([
  "model",
  "messages",
  "stream",
  "temperature",
  "top_p",
  "presence_penalty",
  "frequency_penalty",
  "max_tokens",
  "stop",
  "response_format",
]);
const MAX_BODY_BYTES = 300 * 1024; // 单次请求体上限，约 6 万 token
const MAX_PROMPT_CHARS = 120000; // 单次 messages 文本总量上限
const MAX_OUTPUT_TOKENS = 8192; // 客户端显式传 max_tokens 时的夹紧上限
const RATE_PER_MINUTE = 20; // 单 IP 每分钟请求数
const RATE_PER_DAY = 400; // 单 IP 每天请求数

// 基于 Cache API 的轻量计数，不需要额外绑定 KV
async function bumpRate(key, ttlSeconds) {
  try {
    const cache = caches.default;
    const cacheKey = new Request(
      "https://rate-limit.internal/" + encodeURIComponent(key),
    );
    const hit = await cache.match(cacheKey);
    const n = (hit ? Number(await hit.text()) || 0 : 0) + 1;
    await cache.put(
      cacheKey,
      new Response(String(n), {
        headers: { "cache-control": `s-maxage=${ttlSeconds}` },
      }),
    );
    return n;
  } catch (e) {
    return 0; // 计数失败时放行，避免误伤正常用户
  }
}

const DANGER_CONFIG = {
  needCode: false,
  hideUserApiKey: true,
  disableGPT4: false,
  hideBalanceQuery: true,
  disableFastLink: true,
  customModels: "",
  defaultModel: "deepseek-flash@DeepSeek",
  visionModels: "",
};

async function handleDeepSeek(request, url, env, ctx) {
  if (request.method === "OPTIONS") return json({ body: "OK" });

  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const info = {
    t: new Date().toISOString(),
    path: url.pathname,
    ip,
    ua: request.headers.get("user-agent") || "",
    ref: request.headers.get("referer") || "",
    country: request.headers.get("cf-ipcountry") || "",
    len: Number(request.headers.get("content-length")) || 0,
  };

  // 被拒请求统一记账：console 输出便于 wrangler tail 抓 IP，绑定 KV 为 LOGS 后还会落库 7 天
  const block = (status, reason, extraHeaders = {}) => {
    console.log("DS_BLOCK " + JSON.stringify({ ...info, status, reason }));
    if (env && env.LOGS && ctx) {
      ctx.waitUntil(
        env.LOGS.put(
          `block:${Date.now()}:${ip}`,
          JSON.stringify({ ...info, status, reason }),
          { expirationTtl: 604800 },
        ).catch(() => {}),
      );
    }
    return json({ error: true, message: "请求被拒绝：" + reason }, status, extraHeaders);
  };

  const subPath = "/" + url.pathname.slice("/api/deepseek".length).replace(/^\/+/, "");
  // 只放行前端唯一用到的接口，/user/balance、/models 等一律 404
  if (subPath !== "/chat/completions") return block(404, "path not allowed");
  if (request.method.toUpperCase() !== "POST") return block(405, "method not allowed");

  // 同源校验：挡住别的站点把你的域名当免费接口用
  const origin = request.headers.get("origin");
  if (origin) {
    let sameOrigin = false;
    try {
      sameOrigin = new URL(origin).host === url.host;
    } catch (e) {}
    if (!sameOrigin) return block(403, "cross-origin");
  }

  // 限流：单 IP 每分钟 / 每天
  const minuteKey = `m:${ip}:${Math.floor(Date.now() / 60000)}`;
  if ((await bumpRate(minuteKey, 120)) > RATE_PER_MINUTE) {
    return block(429, "too many requests per minute", { "retry-after": "60" });
  }
  const dayKey = `d:${ip}:${new Date().toISOString().slice(0, 10)}`;
  if ((await bumpRate(dayKey, 86400)) > RATE_PER_DAY) {
    return block(429, "daily quota exceeded", { "retry-after": "3600" });
  }

  if (info.len > MAX_BODY_BYTES) return block(413, "body too large");

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return block(413, "body too large");

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch (e) {
    return block(400, "invalid json");
  }

  const model = String((payload && payload.model) || "");
  if (!ALLOWED_MODELS.has(model)) return block(403, "model not allowed");
  if (!Array.isArray(payload.messages) || payload.messages.length === 0) {
    return block(400, "messages required");
  }

  let chars = 0;
  for (const msg of payload.messages) {
    const content = msg && msg.content;
    if (typeof content === "string") chars += content.length;
    else if (Array.isArray(content)) chars += JSON.stringify(content).length;
  }
  if (chars > MAX_PROMPT_CHARS) return block(413, "prompt too long");

  // 只保留白名单字段；客户端显式给了 max_tokens 时夹到上限
  const body = { messages: payload.messages, model };
  for (const key of Object.keys(payload)) {
    if (ALLOWED_BODY_KEYS.has(key)) body[key] = payload[key];
  }
  if (body.max_tokens) {
    body.max_tokens = Math.min(
      Number(body.max_tokens) || MAX_OUTPUT_TOKENS,
      MAX_OUTPUT_TOKENS,
    );
  }

  // 全局日预算：绑定 D1 后，全站当天请求数超限直接熔断（不看 IP）
  const overBudget = await bumpDailyBudget(env);
  if (overBudget) {
    return block(429, `global daily budget exceeded (${overBudget})`, {
      "retry-after": "3600",
    });
  }

  console.log(
    "DS_CALL " +
      JSON.stringify({ ...info, model, msgs: payload.messages.length, chars }),
  );

  const target = DEEPSEEK_BASE_URL + subPath + url.search;
  const headers = new Headers();
  headers.set("content-type", "application/json");
  headers.set("accept", request.headers.get("accept") || "application/json");

  // 服务端优先使用 Pages 环境变量里的密钥，没有时才回退到请求自带的用户 Key
  const envKey = (env && env.DEEPSEEK_API_KEY) || "";
  const clientAuth = request.headers.get("authorization") || "";
  if (envKey) {
    headers.set("authorization", `Bearer ${envKey}`);
  } else if (clientAuth) {
    headers.set("authorization", clientAuth);
  }

  let upstream;
  try {
    upstream = await fetch(target, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      redirect: "manual",
    });
  } catch (e) {
    return json(
      { error: true, message: "DeepSeek 上游请求失败：" + String(e) },
      502,
    );
  }

  const outHeaders = new Headers(upstream.headers);
  outHeaders.delete("www-authenticate");
  outHeaders.delete("content-encoding");
  outHeaders.delete("content-length");
  outHeaders.delete("transfer-encoding");
  outHeaders.set("x-accel-buffering", "no");
  outHeaders.set("cache-control", "no-cache");

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: outHeaders,
  });
}

async function handleUpstash(request, url, env) {
  if (request.method === "OPTIONS") return json({ body: "OK" });

  // Upstash 地址与 Token 只存在 Pages 环境变量里，前端与源码都不出现
  const endpoint =
    (env && (env.UPSTASH_REDIS_REST_URL || env.UPSTASH_ENDPOINT)) || "";
  const token =
    (env && (env.UPSTASH_REDIS_REST_TOKEN || env.UPSTASH_API_KEY)) || "";

  if (!endpoint || !token) {
    return json(
      { error: true, msg: "Upstash 未配置：请设置环境变量 UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN" },
      500,
    );
  }

  let ep = null;
  try {
    ep = new URL(endpoint);
  } catch (e) {}
  if (!ep || !ep.hostname.endsWith(".upstash.io")) {
    return json({ error: true, msg: "invalid Upstash endpoint" }, 500);
  }

  const rest = url.pathname.slice("/api/upstash/".length).replace(/\/+$/, "");
  const action = rest.split("/")[0];
  // 只允许 get / set
  if (action !== "get" && action !== "set") {
    return json(
      { error: true, msg: "you are not allowed to request " + action },
      403,
    );
  }

  const target = `${ep.origin}/${rest}`;
  const headers = new Headers();
  headers.set("authorization", `Bearer ${token}`);

  const method = request.method.toUpperCase();
  const hasBody = !["GET", "HEAD"].includes(method);

  try {
    const res = await fetch(target, {
      method,
      headers,
      body: hasBody ? request.body : undefined,
    });
    const outHeaders = new Headers(res.headers);
    outHeaders.delete("content-encoding");
    outHeaders.delete("content-length");
    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers: outHeaders,
    });
  } catch (e) {
    return json({ error: true, msg: "upstash fetch failed: " + String(e) }, 502);
  }
}

const NO_CACHE_PATHS = new Set([
  "/",
  "/index.html",
  "/serviceWorker.js",
  "/serviceWorkerRegister.js",
]);

// 三个都配齐才启用，避免只配一半导致「要令牌但换不到令牌」把整站锁死
function turnstileEnabled(env) {
  return Boolean(
    env && env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET && env.TOKEN_SECRET,
  );
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // 线上开启了 ACCESS_CODE，前端据 needCode 决定是否弹访问码输入框
    const needCode = Boolean(env && env.ACCESS_CODE);

    if (url.pathname === "/api/config") {
      return json({
        ...DANGER_CONFIG,
        needCode,
        turnstileSiteKey: turnstileEnabled(env) ? env.TURNSTILE_SITE_KEY : "",
      });
    }

    if (url.pathname === "/api/token") {
      return handleToken(request, env);
    }

    const isDeepSeekApi =
      url.pathname === "/api/deepseek" ||
      url.pathname.startsWith("/api/deepseek/");
    const isUpstashApi = url.pathname.startsWith("/api/upstash/");

    // 访问码闸门：没过校验的请求一律 401，同时记录来源便于排查
    if (
      needCode &&
      request.method !== "OPTIONS" &&
      (isDeepSeekApi || isUpstashApi) &&
      !checkAccessCode(request, env)
    ) {
      console.log(
        "DS_BLOCK " +
          JSON.stringify({
            t: new Date().toISOString(),
            path: url.pathname,
            ip: request.headers.get("cf-connecting-ip") || "unknown",
            ua: request.headers.get("user-agent") || "",
            ref: request.headers.get("referer") || "",
            status: 401,
            reason: "access code",
          }),
      );
      return json({ error: true, message: "访问密码错误" }, 401);
    }

    // 配置了人机验证后，聊天接口必须带换来的短期令牌
    if (
      isDeepSeekApi &&
      turnstileEnabled(env) &&
      request.method !== "OPTIONS" &&
      !(await verifyAccessToken(request.headers.get("x-access-token") || "", env))
    ) {
      console.log(
        "DS_BLOCK " +
          JSON.stringify({
            t: new Date().toISOString(),
            path: url.pathname,
            ip: request.headers.get("cf-connecting-ip") || "unknown",
            ua: request.headers.get("user-agent") || "",
            status: 401,
            reason: "access token",
          }),
      );
      return json(
        { error: true, message: "需要人机验证：请刷新页面重新验证" },
        401,
      );
    }

    if (isDeepSeekApi) {
      return handleDeepSeek(request, url, env, ctx);
    }
    if (isUpstashApi) {
      return handleUpstash(request, url, env);
    }

    const res = await env.ASSETS.fetch(request);
    if (NO_CACHE_PATHS.has(url.pathname)) {
      const headers = new Headers(res.headers);
      headers.set("cache-control", "no-cache, no-store, must-revalidate");
      return new Response(res.body, {
        status: res.status,
        statusText: res.statusText,
        headers,
      });
    }
    return res;
  },
};
