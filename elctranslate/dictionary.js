import * as cache from './cache.js';

const CACHE_TTL = 7 * 24 * 60 * 60 * 1000;
const CACHE_PREFIX = 'dict:v1:';
const WORD_LIMIT = 60;

export function normalizeWord(text) {
  return String(text || '').trim().replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '').replace(/\s+/g, ' ');
}

export function canDictionary(text) {
  const word = normalizeWord(text);
  if (!word || word.length > WORD_LIMIT) return false;
  if (!/^[A-Za-z][A-Za-z' -]*$/.test(word)) return false;
  return word.split(' ').filter(Boolean).length <= 6;
}

function stripHtml(value) {
  return String(value || '')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function deepText(value) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(deepText).filter(Boolean).join('；');
  if (typeof value === 'object') {
    if (value.i != null) return deepText(value.i);
    if (value.l != null) return deepText(value.l);
    if (value.value != null) return deepText(value.value);
    if (value.tr) return deepText(value.tr);
  }
  return '';
}

function parseSummary(ecWord) {
  const values = [];
  for (const item of ecWord?.trs || []) {
    const text = stripHtml(deepText(item));
    if (text) values.push(text);
  }
  return values;
}

function parseForms(ecWord) {
  const forms = [];
  for (const item of ecWord?.wfs || []) {
    const name = stripHtml(deepText(item?.wf?.name));
    const value = stripHtml(deepText(item?.wf?.value));
    if (name && value) forms.push({ name, value });
  }
  return forms;
}

function parseExamples(content) {
  const examples = [];
  for (const item of content?.sents || []) {
    const en = stripHtml(deepText(item?.sentSpeech || item?.sentOrig));
    const zh = stripHtml(deepText(item?.sentTrans));
    if (!en && !zh) continue;
    examples.push({
      en,
      zh,
      source: stripHtml(deepText(item?.source)),
      phrases: (item?.usages || []).map(x => ({
        en: stripHtml(deepText(x?.phrase)),
        zh: stripHtml(deepText(x?.phraseTrans)),
      })).filter(x => x.en && x.zh),
    });
  }
  return examples;
}

function parseSenses(data, summary) {
  const senses = [];
  for (const word of data?.expand_ec?.word || []) {
    const pos = stripHtml(deepText(word?.pos));
    for (const item of word?.transList || []) {
      const trans = stripHtml(deepText(item?.trans));
      if (!trans) continue;
      const content = item?.content || {};
      senses.push({
        pos,
        detailPos: stripHtml(deepText(content.detailPos)),
        trans,
        examples: parseExamples(content),
      });
    }
  }
  if (senses.length) return senses;

  for (const line of summary) {
    const match = line.match(/^((?:[a-z]+\.)(?:\s*[&/]\s*[a-z]+\.)*)\s*(.*)$/i);
    const pos = match?.[1] || '';
    const rest = match?.[2] || line;
    for (const part of rest.split(/[；;]/)) {
      const trans = stripHtml(part);
      if (trans) senses.push({ pos, detailPos: '', trans, examples: [] });
    }
  }
  return senses;
}

function parsePhrases(data, word) {
  const phrases = [];
  const seen = new Set();
  const add = (en, zh) => {
    en = stripHtml(en);
    zh = stripHtml(zh);
    if (!en || !zh) return;
    const key = en.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    phrases.push({ en, zh });
  };

  for (const item of data?.phrs?.phrs || []) {
    add(deepText(item?.phr?.headword), deepText(item?.phr?.trs));
  }
  for (const item of data?.web_trans?.['web-translation'] || []) {
    const en = stripHtml(deepText(item?.key));
    if (!en || en.toLowerCase() === word.toLowerCase()) continue;
    const zh = (item?.trans || [])
      .map(x => stripHtml(deepText(x?.value || x)))
      .filter(Boolean)
      .slice(0, 3)
      .join('；');
    add(en, zh);
  }
  return phrases.slice(0, 30);
}

function parseSynonyms(data) {
  return (data?.syno?.synos || []).map(item => ({
    pos: stripHtml(deepText(item?.syno?.pos)),
    words: (item?.syno?.ws || []).map(x => stripHtml(deepText(x?.w))).filter(Boolean),
    translation: stripHtml(deepText(item?.syno?.tran)),
  })).filter(item => item.words.length);
}

function parseRelated(data) {
  return (data?.rel_word?.rels || []).map(item => ({
    pos: stripHtml(deepText(item?.rel?.pos)),
    words: (item?.rel?.words || []).map(x => ({
      word: stripHtml(deepText(x?.word)),
      translation: stripHtml(deepText(x?.tran)),
    })).filter(x => x.word),
  })).filter(item => item.words.length);
}

function parseBilingualExamples(data) {
  const examples = [];
  for (const item of data?.blng_sents_part?.['sentence-pair'] || []) {
    const en = stripHtml(deepText(item?.sentence || item?.['sentence-eng']));
    const zh = stripHtml(deepText(item?.['sentence-translation']));
    if (en && zh) examples.push({ en, zh });
  }
  return examples.slice(0, 6);
}

function parseEnglishDefinitions(data) {
  const groups = [];
  for (const item of data?.ee?.word?.trs || []) {
    const pos = stripHtml(deepText(item?.pos));
    const tr = Array.isArray(item?.tr) ? item.tr : item?.tr ? [item.tr] : [];
    const definitions = tr
      .map(x => stripHtml(deepText(x?.l?.i || x)))
      .filter(Boolean)
      .slice(0, 5);
    if (definitions.length) groups.push({ pos, definitions });
  }
  return groups.slice(0, 6);
}

function parseEtymology(data) {
  const text = stripHtml(deepText(data?.etym?.etyms?.zh?.[0]?.value));
  return text.length > 1200 ? text.slice(0, 1200) + '…' : text;
}

function hasEntryContent(entry) {
  return entry.summary.length || entry.senses.length || entry.phrases.length ||
    entry.synonyms.length || entry.related.length || entry.examples.length ||
    entry.englishDefinitions.length || entry.etymology;
}

function buildEntry(data, requestedWord) {
  const ecWord = data?.ec?.word?.[0] || {};
  const actualWord = stripHtml(deepText(ecWord['return-phrase'])) ||
    stripHtml(deepText(data?.['return-phrase'])) || requestedWord;
  const us = stripHtml(deepText(ecWord.usphone));
  const uk = stripHtml(deepText(ecWord.ukphone));
  const summary = parseSummary(ecWord);
  const entry = {
    word: actualWord,
    phonetic: { us, uk },
    audio: {
      us: `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(actualWord)}&type=2`,
      uk: `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(actualWord)}&type=1`,
    },
    summary,
    forms: parseForms(ecWord),
    senses: parseSenses(data, summary),
    phrases: parsePhrases(data, actualWord),
    synonyms: parseSynonyms(data),
    related: parseRelated(data),
    examples: parseBilingualExamples(data),
    englishDefinitions: parseEnglishDefinitions(data),
    etymology: parseEtymology(data),
    examTypes: (data?.ec?.exam_type || []).map(x => stripHtml(deepText(x))).filter(Boolean),
    source: '有道词典',
    sourceUrl: `https://dict.youdao.com/result?word=${encodeURIComponent(actualWord)}&lang=en`,
    fetchedAt: Date.now(),
    cached: false,
  };
  if (!hasEntryContent(entry)) throw Error('词典未收录这个单词或短语');
  return entry;
}

async function fetchEntry(word) {
  let response;
  try {
    response = await fetch('https://dict.youdao.com/jsonapi?q=' + encodeURIComponent(word), {
      method: 'GET',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(9000),
    });
  } catch (error) {
    if (error?.name === 'TimeoutError') throw Error('词典服务响应超时');
    if (error instanceof TypeError) throw Error('词典服务连接失败，请检查网络');
    throw error;
  }
  if (!response.ok) throw Error('词典服务请求失败（HTTP ' + response.status + '）');
  let data;
  try {
    data = await response.json();
  } catch {
    throw Error('词典服务没有返回有效数据');
  }
  return buildEntry(data, word);
}

export async function lookupDictionary(text, { privateMode = false, cacheMB = 1024 } = {}) {
  const word = normalizeWord(text);
  if (!canDictionary(word)) throw Error('请选择一个英文单词或短语');
  const key = await cache.hash(CACHE_PREFIX + word.toLowerCase());
  let stale = null;

  if (!privateMode && cacheMB > 0) {
    const old = await cache.lookup(key).catch(() => null);
    if (old?.text) {
      try {
        const entry = JSON.parse(old.text);
        if (entry?.word && entry?.fetchedAt && Date.now() - entry.fetchedAt < CACHE_TTL) {
          return { ...entry, cached: true };
        }
        if (entry?.word) stale = entry;
      } catch {}
    }
  }

  let entry;
  try {
    entry = await fetchEntry(word);
  } catch (error) {
    if (stale) return { ...stale, cached: true, stale: true };
    throw error;
  }

  if (!privateMode && cacheMB > 0) {
    await cache.persist(key, 'dictionary', { text: JSON.stringify(entry), quality: 'dict' }, cacheMB).catch(() => {});
  }
  return entry;
}
