import { OnDeviceAggregator } from '../public/native/aggregator.js';
import { createFetchAdapter, createHttpClient } from '../public/native/http.js';
import { SOURCE_DEFS } from '../public/native/sources.js';

const memory = new Map();
const storage = {
  getItem: (key) => (memory.has(key) ? memory.get(key) : null),
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: (key) => memory.delete(key),
};

const http = createHttpClient(createFetchAdapter());
const aggregator = new OnDeviceAggregator({ http, storage, sources: SOURCE_DEFS, logger: console });

let failed = false;
try {
  console.log('正在用手机端抓取引擎的同一套代码直连各高校官网…');
  const snapshot = await aggregator.getSnapshot();
  console.log('\n汇总：', JSON.stringify(snapshot.stats));
  for (const source of snapshot.sources) {
    console.log(`- ${source.name}: ${source.status === 'ok' ? '成功' : '失败'} | 保留 ${source.count} 场 | 官网可选 ${source.availableTotal ?? '未知'} 条${source.error ? ` | ${source.error}` : ''}`);
    if (source.status !== 'ok') failed = true;
  }
  console.log('\n各校样例：');
  for (const source of snapshot.sources) {
    const samples = snapshot.events.filter((event) => event.schoolId === source.id).slice(0, 2);
    if (!samples.length) console.log(`- ${source.name}: 当前窗口无场次`);
    for (const event of samples) {
      console.log(`  · ${event.schoolShort} | ${event.company} | ${event.startAt}${event.endAt ? ' ~ ' + event.endAt : ''} | ${event.place} | ${event.mode} | ${event.url}`);
    }
  }
  const required = ['company', 'startAt', 'place', 'schoolId', 'url'];
  for (const event of snapshot.events) {
    for (const field of required) {
      if (!event[field] || String(event[field]).trim() === '') {
        console.error(`字段缺失: ${event.key} -> ${field}`);
        failed = true;
      }
    }
    if (Number.isNaN(new Date(event.startAt).getTime())) {
      console.error(`无效时间: ${event.key} -> ${event.startAt}`);
      failed = true;
    }
    try {
      const url = new URL(event.url);
      if (!/^https?:$/.test(url.protocol)) throw new Error('protocol');
    } catch {
      console.error(`无效链接: ${event.key} -> ${event.url}`);
      failed = true;
    }
    if (event.mode === 'online' && !event.place) {
      console.error(`线上活动无地点占位: ${event.key}`);
      failed = true;
    }
  }
  const upcoming = snapshot.events.filter((event) => event.status !== 'ended').slice(0, 8);
  console.log('\n接下来可参加的场次（最多 8 条）：');
  for (const event of upcoming) console.log(`  · ${event.schoolShort} | ${event.company} | ${event.startAt} | ${event.place}`);
  if (snapshot.sources.length !== SOURCE_DEFS.length || !snapshot.events.length) {
    console.error('来源数量或事件总数异常');
    failed = true;
  }
} catch (error) {
  console.error('手机端抓取引擎实时验证失败：', error);
  failed = true;
}
process.exit(failed ? 1 : 0);
