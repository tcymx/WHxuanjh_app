/* Phone-side HTTP layer.
 *
 * In the Capacitor APK every request is executed by the native HTTP plugin
 * (OkHttp on Android / URLSession on iOS), so requests go straight from the
 * phone to the university website without browser CORS restrictions. The
 * standard fetch adapter is used for unit tests and for the optional web/API
 * development mode. */

const BASE_HEADERS = {
  'user-agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 WuhanCampusTalkMobile/2.0',
  'accept-language': 'zh-CN,zh;q=0.9,en;q=0.6',
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function isNativeShell(capacitor = globalThis.Capacitor) {
  if (!capacitor) return false;
  try {
    if (typeof capacitor.isNativePlatform === 'function') return Boolean(capacitor.isNativePlatform());
    if (typeof capacitor.getPlatform === 'function') return capacitor.getPlatform() !== 'web';
  } catch {
    return false;
  }
  return false;
}

function bufferToBase64(buffer) {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Adapter around @capacitor/core's CapacitorHttp plugin.
 * The plugin returns already-decoded text when responseType is "text".
 */
export function createCapacitorHttpAdapter(capacitor = globalThis.Capacitor) {
  const plugin = capacitor?.Plugins?.CapacitorHttp;
  if (!plugin || typeof plugin.request !== 'function') {
    throw new Error('CapacitorHttp 原生网络插件不可用');
  }
  return async function capacitorRequest({ url, method = 'GET', headers = {}, body, timeoutMs = 20_000 }) {
    const options = {
      url,
      method,
      headers: { ...headers },
      responseType: 'text',
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
    };
    if (body !== undefined && body !== null) options.data = body;
    const nativeResponse = await plugin.request(options);
    const status = Number(nativeResponse?.status) || 0;
    let text = '';
    if (typeof nativeResponse?.data === 'string') text = nativeResponse.data;
    else if (nativeResponse?.data !== undefined && nativeResponse?.data !== null) text = JSON.stringify(nativeResponse.data);
    return makeResponse(status, text);
  };
}

function makeResponse(status, text) {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => text,
    json: async () => {
      try {
        return JSON.parse(text);
      } catch {
        throw new Error('上游返回了无法解析的数据');
      }
    },
  };
}

export function createFetchAdapter(fetchImpl) {
  // Resolve globalThis.fetch at call time so tests and host environments can
  // install their own implementation after this module has been imported.
  const invoke = typeof fetchImpl === 'function' ? fetchImpl : (...args) => globalThis.fetch(...args);
  return async function fetchRequest({ url, method = 'GET', headers = {}, body, timeoutMs = 20_000 }) {
    let response;
    try {
      response = await invoke(url, {
        method,
        headers: { ...headers },
        body,
        redirect: 'follow',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') throw new Error('来源网站响应超时');
      throw error;
    }
    const text = await response.text();
    return {
      status: response.status,
      ok: response.ok,
      headers: response.headers,
      text: async () => text,
      json: async () => {
        try {
          return JSON.parse(text);
        } catch {
          throw new Error('上游返回了无法解析的数据');
        }
      },
    };
  };
}

/**
 * Small HTTP client used by the scrapers: adds browser-like headers, a short
 * retry for transient failures and the same text()/json() helper contract as
 * the original Node implementation.
 */
export function createHttpClient(adapter) {
  if (typeof adapter !== 'function') throw new Error('HTTP adapter is required');

  async function request(url, { method = 'GET', headers = {}, body, retries = 1, timeoutMs = 20_000 } = {}) {
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      let response;
      try {
        response = await adapter({ url, method, headers: { ...BASE_HEADERS, ...headers }, body, timeoutMs });
      } catch (error) {
        lastError = error;
        if (attempt < retries) {
          await sleep(300);
          continue;
        }
        throw error;
      }
      if (response.status >= 500 && attempt < retries) {
        lastError = new Error(`上游暂时不可用（HTTP ${response.status}）`);
        await sleep(300);
        continue;
      }
      return response;
    }
    throw lastError || new Error('请求失败');
  }

  async function text(url, options) {
    const response = await request(url, options);
    if (!response.ok) throw new Error(`上游返回 HTTP ${response.status}`);
    return response.text();
  }

  async function json(url, options) {
    const response = await request(url, options);
    if (!response.ok) throw new Error(`上游返回 HTTP ${response.status}`);
    return response.json();
  }

  return { request, text, json };
}

export { bufferToBase64, makeResponse };
