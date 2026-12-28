import { OnDeviceAggregator } from './aggregator.js';
import { createCapacitorHttpAdapter, createFetchAdapter, createHttpClient } from './http.js';
import { SOURCE_DEFS } from './sources.js';

/**
 * Create the phone-side data runtime. In the Capacitor shell the WebView global
 * exposes the registered CapacitorHttp plugin, so all four university requests
 * leave the phone through native HTTP. `fetch` remains a fallback for local
 * browser testing of the engine.
 */
export function createNativeRuntime(capacitor = globalThis.Capacitor) {
  const plugin = capacitor?.Plugins?.CapacitorHttp;
  const nativeTransport = typeof plugin?.request === 'function';
  const adapter = nativeTransport ? createCapacitorHttpAdapter(capacitor) : createFetchAdapter();
  const http = createHttpClient(adapter);
  const aggregator = new OnDeviceAggregator({
    http,
    sources: SOURCE_DEFS,
    storage: globalThis.localStorage,
  });
  return {
    transport: nativeTransport ? 'capacitor-http' : 'fetch-fallback',
    aggregator,
    request: (path, options) => aggregator.request(path, options),
  };
}
