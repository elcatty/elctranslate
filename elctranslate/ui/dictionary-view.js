function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function section(title) {
  const wrap = el('section', 'dict-section');
  wrap.append(el('h4', '', title));
  return wrap;
}

function addExamples(wrap, examples) {
  if (!examples.length) return;
  const sec = section('双语例句');
  for (const example of examples.slice(0, 8)) {
    const box = el('div', 'dict-example');
    box.append(el('b', '', example.en));
    box.append(el('span', '', example.zh));
    sec.append(box);
  }
  wrap.append(sec);
}

export function renderDictionary(entry, { compact = false } = {}) {
  const wrap = el('article', 'dict-entry' + (compact ? ' compact' : ''));
  const head = el('div', 'dict-head');
  const main = el('div', 'grow');
  main.append(el('h1', 'dict-word', entry.word));
  const phonetic = el('div', 'dict-phonetic');
  if (entry.phonetic?.us) phonetic.append(el('span', '', '美 /' + entry.phonetic.us + '/'));
  if (entry.phonetic?.uk) phonetic.append(el('span', '', '英 /' + entry.phonetic.uk + '/'));
  if (phonetic.childNodes.length) main.append(phonetic);
  head.append(main);
  wrap.append(head);

  if (entry.summary?.length) wrap.append(el('p', 'dict-summary', entry.summary.join('；')));
  if (entry.examTypes?.length) {
    const tags = el('div', 'dict-tags');
    for (const tag of entry.examTypes.slice(0, 10)) tags.append(el('span', 'dict-tag', tag));
    wrap.append(tags);
  }

  if (entry.forms?.length) {
    const sec = section('词形变化');
    for (const form of entry.forms) {
      const row = el('div', 'dict-sense');
      row.append(el('span', 'dict-pos', ''));
      row.append(el('div', 'dict-trans', form.name + '：' + form.value));
      sec.append(row);
    }
    wrap.append(sec);
  }

  if (entry.senses?.length) {
    const groups = new Map();
    for (const sense of entry.senses) {
      const pos = sense.pos || '释义';
      if (!groups.has(pos)) groups.set(pos, []);
      groups.get(pos).push(sense);
    }
    for (const [pos, list] of groups) {
      const sec = section(pos === '释义' ? '详细释义' : pos + ' 详细释义');
      for (const sense of list) {
        const row = el('div', 'dict-sense');
        row.append(el('span', 'dict-pos', sense.detailPos || ''));
        row.append(el('div', 'dict-trans', sense.trans));
        sec.append(row);
      }
      wrap.append(sec);
    }
  }

  if (entry.phrases?.length) {
    const sec = section('短语与搭配');
    for (const phrase of entry.phrases.slice(0, 40)) {
      const row = el('div', 'dict-phrase');
      row.append(el('b', '', phrase.en));
      row.append(el('span', '', phrase.zh));
      sec.append(row);
    }
    wrap.append(sec);
  }

  const examples = [];
  const seen = new Set();
  const add = example => {
    if (!example?.en || !example?.zh || seen.has(example.en)) return;
    seen.add(example.en);
    examples.push(example);
  };
  for (const example of entry.examples || []) add(example);
  for (const sense of entry.senses || []) for (const example of sense.examples || []) add(example);
  addExamples(wrap, examples);

  if (entry.synonyms?.length) {
    const sec = section('同义词');
    for (const group of entry.synonyms.slice(0, 8)) {
      const row = el('div', 'dict-sense');
      row.append(el('span', 'dict-pos', group.pos || ''));
      row.append(el('div', 'dict-trans', group.words.join('、') + (group.translation ? ' — ' + group.translation : '')));
      sec.append(row);
    }
    wrap.append(sec);
  }

  if (entry.related?.length) {
    const sec = section('派生词 / 相关词');
    for (const group of entry.related.slice(0, 8)) {
      for (const word of group.words.slice(0, 10)) {
        const row = el('div', 'dict-sense');
        row.append(el('span', 'dict-pos', group.pos || ''));
        row.append(el('div', 'dict-trans', word.word + (word.translation ? '：' + word.translation : '')));
        sec.append(row);
      }
    }
    wrap.append(sec);
  }

  if (entry.englishDefinitions?.length) {
    const sec = section('英文释义');
    for (const group of entry.englishDefinitions.slice(0, 8)) {
      for (const definition of group.definitions.slice(0, 6)) {
        const row = el('div', 'dict-sense');
        row.append(el('span', 'dict-pos', group.pos || ''));
        row.append(el('div', 'dict-trans', definition));
        sec.append(row);
      }
    }
    wrap.append(sec);
  }

  if (entry.etymology) {
    const sec = section('词源');
    sec.append(el('p', 'dict-etymology', entry.etymology));
    wrap.append(sec);
  }

  const source = el('p', 'dict-source');
  source.textContent = '来源：' + (entry.source || '有道词典') + (entry.cached ? ' · 本机缓存' : '') + ' · ' + (entry.sourceUrl || '');
  wrap.append(source);
  return wrap;
}

export function dictionaryToMarkdown(entry) {
  const lines = ['# ' + entry.word, ''];
  if (entry.phonetic?.us) lines.push('- 美 /' + entry.phonetic.us + '/');
  if (entry.phonetic?.uk) lines.push('- 英 /' + entry.phonetic.uk + '/');
  if (entry.summary?.length) lines.push('', entry.summary.join('；'));
  if (entry.forms?.length) {
    lines.push('', '## 词形变化', '');
    for (const form of entry.forms) lines.push('- ' + form.name + '：' + form.value);
  }
  if (entry.senses?.length) {
    lines.push('', '## 详细释义', '');
    for (const sense of entry.senses) {
      lines.push('- ' + [sense.pos, sense.detailPos, sense.trans].filter(Boolean).join(' '));
    }
  }
  if (entry.phrases?.length) {
    lines.push('', '## 短语与搭配', '');
    for (const phrase of entry.phrases) lines.push('- **' + phrase.en + '** — ' + phrase.zh);
  }
  const examples = [];
  const seen = new Set();
  for (const example of [...(entry.examples || []), ...(entry.senses || []).flatMap(s => s.examples || [])]) {
    if (!example?.en || !example?.zh || seen.has(example.en)) continue;
    seen.add(example.en);
    examples.push(example);
  }
  if (examples.length) {
    lines.push('', '## 双语例句', '');
    for (const example of examples.slice(0, 8)) lines.push('- ' + example.en, '  - ' + example.zh);
  }
  if (entry.synonyms?.length) {
    lines.push('', '## 同义词', '');
    for (const group of entry.synonyms) {
      lines.push('- ' + [group.pos, group.words.join('、'), group.translation].filter(Boolean).join(' '));
    }
  }
  if (entry.related?.length) {
    lines.push('', '## 派生词 / 相关词', '');
    for (const group of entry.related) {
      for (const word of group.words) {
        lines.push('- ' + [group.pos, word.word, word.translation].filter(Boolean).join(' '));
      }
    }
  }
  if (entry.englishDefinitions?.length) {
    lines.push('', '## 英文释义', '');
    for (const group of entry.englishDefinitions) {
      for (const definition of group.definitions) lines.push('- ' + [group.pos, definition].filter(Boolean).join(' '));
    }
  }
  if (entry.etymology) lines.push('', '## 词源', '', entry.etymology);
  lines.push('', '---', '', '来源：' + (entry.source || '有道词典'));
  return lines.join('\n') + '\n';
}
