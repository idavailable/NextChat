// Cloudflare Pages Advanced Mode Worker（静态导出 out/ 里的同源 API 层）
// 1. /api/config      —— 告诉前端服务端已配置好，无需用户填 Key
// 2. /api/deepseek/*  —— 代理 DeepSeek，注入 Pages 环境变量 DEEPSEEK_API_KEY
// 3. /api/upstash/*   —— 代理 Upstash Redis（endpoint/token 由 Pages 环境变量注入）
// 4. 其余请求交给静态资源 ASSETS

const DEEPSEEK_BASE_URL = "https://api.deepseek.com/v1";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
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

async function handleDeepSeek(request, url, env) {
  if (request.method === "OPTIONS") return json({ body: "OK" });

  const subPath = url.pathname.slice("/api/deepseek".length) || "/";
  const target =
    DEEPSEEK_BASE_URL +
    (subPath.startsWith("/") ? subPath : "/" + subPath) +
    url.search;

  const headers = new Headers();
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  headers.set("accept", request.headers.get("accept") || "application/json");

  // 服务端优先使用 Pages 环境变量里的密钥，没有时才回退到请求自带的用户 Key
  const envKey = (env && env.DEEPSEEK_API_KEY) || "";
  const clientAuth = request.headers.get("authorization") || "";
  if (envKey) {
    headers.set("authorization", `Bearer ${envKey}`);
  } else if (clientAuth) {
    headers.set("authorization", clientAuth);
  }

  const method = request.method.toUpperCase();
  const hasBody = !["GET", "HEAD"].includes(method);

  let upstream;
  try {
    upstream = await fetch(target, {
      method,
      headers,
      body: hasBody ? request.body : undefined,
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/config") {
      return json(DANGER_CONFIG);
    }
    if (
      url.pathname === "/api/deepseek" ||
      url.pathname.startsWith("/api/deepseek/")
    ) {
      return handleDeepSeek(request, url, env);
    }
    if (url.pathname.startsWith("/api/upstash/")) {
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
