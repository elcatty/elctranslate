// elctranslate • web reader. Originals stay in place, including live nodes and event handlers.
(() => {
  'use strict';
  if (globalThis.__lumePage || !(document instanceof HTMLDocument) || !document.documentElement) return;
  // Edge can provide an HTML document shell around a MIME viewer; its child reader
  // owns the PDF's UI, policy and progress reporting.
  const shell=document.body;
  if (shell && !shell.childElementCount && !document.head?.childElementCount &&
      shell.style.overflow==='hidden' && shell.style.height==='100%' && shell.style.width==='100%' &&
      !shell.textContent.trim()) return;
  if (document.contentType==='application/pdf' ||
      document.body?.children.length===1 &&
      document.body.firstElementChild.matches('embed[type="application/pdf" i],object[type="application/pdf" i],embed[type="application/x-google-chrome-pdf" i]')) return;
  globalThis.__lumePage = true;
  const topLevel = window === top;
  const runtime = chrome.runtime;
  const own = new WeakSet();
  const blocks = new Map();
  const hostParts = new WeakMap();
  const dirty = new Map(), tasks = new Set(), deferred = new Set(), failed = new Set();
  const blockers = [
    'script','style','noscript','template','textarea','select','option','input','datalist','audio',
    'video','canvas','object','iframe','embed','pre','code','samp','kbd','var','svg','math','rt',
    '[contenteditable]:not([contenteditable="false" i])','[role="textbox"]','[role="searchbox"]',
    '[role="combobox"]','[translate="no" i]','.notranslate','[hidden]','[inert]','[aria-hidden="true"]',
    '.katex','.katex-display','.MathJax','mjx-container','.cm-editor','.monaco-editor','.CodeMirror','.ace_editor',
    '[data-slate-editor]','.ProseMirror','.ql-editor','.hljs','[data-lume]','.sr-only','.visually-hidden',
    '.authors','.author-list','.authors-list','.author-name','.author-names','.contrib-group',
    '.c-article-author-list','.loa','[itemprop="author"]','[rel~="author"]','[data-testid="authors"]',
    'app-summary-authors','[class*="author-list" i]','[class*="authors-list" i]','[data-ta*="author" i]',
    '[data-private]','[data-1p-ignore]','[data-lpignore]','[autocomplete="one-time-code"]'
  ].join(',');
  const boundary = [
    'address','article','aside','blockquote','body','button','caption','dd','details','dialog','div',
    'dt','figcaption','figure','footer','form','header','h1','h2','h3','h4','h5','h6','label',
    'legend','li','main','nav','p','section','summary','table','td','th','ul','ol','dl',
    '[role="button"]','[role="heading"]','[role="paragraph"]','[role="menuitem"]'
  ].join(',');
  const control = 'button,label,summary,[role="button"],[role="menuitem"],nav a';
  const academicHost = /(?:^|\.)(?:clarivate\.com|webofscience\.com|wolterskluwer\.com|springer(?:nature)?\.com|acm\.org|ieee\.org|arxiv\.org|biorxiv\.org|medrxiv\.org|sciencedirect\.com|elsevier\.com|wiley\.com|nature\.com|science\.org|mdpi\.com|pubmed\.ncbi\.nlm\.nih\.gov|pmc\.ncbi\.nlm\.nih\.gov|tandfonline\.com|jstor\.org|scopus\.com|researchgate\.net|semanticscholar\.org|openreview\.net|scholar\.google\.[a-z.]+)$/i;
  let config, active = false, scholarly = false, generation = 0, stateRequest = 0;
  let executing = 0, refining = 0, pumping = 0, checking = 0, reporting = 0;
  let nextScan = 0, swept = 0, lastAddress = location.href;
  let jobs = [], seenRoots = new Set();
  const squash = s => s.replace(/[\u200b\u00ad\ufeff]/g, '').replace(/\s+/g,' ').trim();
  const owning = n => (n?.nodeType === 1 ? n : n?.parentElement)?.closest(boundary);
  const hasEnglish = s => {
    const x = s.replace(/LUME9\d{3}/g,'').replace(/(?:https?:\/\/|www\.)\S+|[\w.%+-]+@[\w.-]+\.\w+|(?:doi:\s*)?10\.\d{4,9}\/\S+/ig,'');
    if (!/[a-z]{2}/i.test(x) || /^\s*[A-Za-z0-9_-]{24,}\s*$/.test(x)) return false;
    if (/^[\s\d+().[\]·•/—–-]*[a-z]{1,4}[\s\d+().[\]·•/—–-]*$/i.test(x) && /\d/.test(x)) return false;
    const han = x.match(/\p{Script=Han}/gu)?.length || 0;
    return !han || (x.match(/[A-Za-z]{2,}/g)?.length || 0) > Math.max(3,han/2);
  };
  const isAcademic = () => academicHost.test(location.hostname) || !!document.querySelector(
    'meta[name="citation_title"],meta[name="citation_doi"],meta[name="DC.identifier" i][content*="10."],article [id="abstract" i],article [class~="abstract"],[itemtype$="/ScholarlyArticle"]');
  const inEnglish = p => !p.closest(blockers) && !p.isContentEditable && document.designMode!=='on';
  function visible(el) {
    return el.checkVisibility ? el.checkVisibility({opacityProperty:true,visibilityProperty:true}) :
      !!el.getClientRects().length && getComputedStyle(el).visibility==='visible';
  }
  const fine = result => result?.quality === 'ai' || result?.quality === 'manual';
  const qualityName = result => ({manual:'术语',ai:'精翻',quick:'初译'}[result?.quality] || '初译');
  const hasAutoAI = () => config && config.mode !== 'fast' && !config.localOnly && config.settings?.providers?.some(s => s.enabled && s.auto && s.type === 'openai');
  const poolChannels = () => Math.max(1, (config?.settings?.providers || []).filter(s => s.enabled && s.auto && !s.backup && s.type === 'openai').reduce((sum, s) => sum + (Number(s.channels) || 1), 0));
  function updateBadge(p) {
    if (!p.host) return;
    if (p.pending && fine(p.pending)) p.host.dataset.lumeBadge = '精翻已就绪';
    else if (p.output?.quality === 'quick' && (failed.has(p) || (p.output.refine && hasAutoAI()))) p.host.dataset.lumeBadge = '初译';
    else delete p.host.dataset.lumeBadge;
  }
  async function send(type, props = {}) {
    try {
      const result = await runtime.sendMessage({type,...props});
      if (result?.error) throw new Error(result.error);
      if (!result) throw new Error('服务未响应，请稍后重试');
      return result;
    } catch (e) {
      if (!runtime.id) shutdown();
      throw e;
    }
  }
  const quietly = (type,props) => send(type,props).catch(()=>{});
  const valid = part => active && part.epoch === generation && !part.dead &&
    part.anchor.isConnected && part.owner.contains(part.anchor) && !part.owner.isContentEditable;

  const displayMath = '.katex-display,mjx-container[display="true"],math[display="block"],.MathJax_Display,.MJXc-display';
  const inlineCode = 'code,samp,kbd,var';
  const inlineMath = '.katex,mjx-container,.MathJax,.MathJax_SVG,.MathJax_CHTML,.mjx-chtml,math,.mwe-math-element,img.mwe-math-fallback-image-inline,img.math,img.tex,img.latex';
  function isInlineToken(n) {
    if (!n || n.nodeType !== 1 || own.has(n)) return false;
    if (n.matches('pre,pre *,[hidden],[inert],[aria-hidden="true"],[data-private],[data-1p-ignore],[data-lpignore],[autocomplete="one-time-code"]') || !visible(n)) return false;
    if (n.matches(displayMath) || n.closest(displayMath)) return false;
    if (n.matches('.katex')) return true;
    if (n.matches('mjx-container')) return n.getAttribute('display') !== 'true';
    if (n.matches('.MathJax,.MathJax_SVG,.MathJax_CHTML,.mjx-chtml')) return !n.closest('mjx-container');
    if (n.matches('math')) return n.getAttribute('display') !== 'block' && !n.closest('.katex,mjx-container,.MathJax,.MathJax_SVG,.MathJax_CHTML,.mjx-chtml,.mwe-math-element');
    if (n.matches('.mwe-math-element')) return !n.querySelector('img.mwe-math-fallback-image-display');
    if (n.matches('img.mwe-math-fallback-image-inline,img.math,img.tex,img.latex')) return true;
    if (n.matches(inlineCode)) return !n.closest('pre') && (n.textContent || '').trim().length <= 160 && getComputedStyle(n).display !== 'block';
    if (n.matches('span[translate="no" i],span.notranslate') && !n.closest('pre') && (n.textContent || '').trim().length <= 160) {
      return !!n.querySelector(inlineMath + ',' + inlineCode);
    }
    return false;
  }
  function mathToText(node) {
    if (!node) return '';
    if (node.nodeType === 3) return node.data;
    if (node.nodeType !== 1) return '';
    const tag = node.tagName.toLowerCase();
    if (tag === 'annotation' || tag === 'annotation-xml') return '';
    const kids = [...node.children].map(mathToText);
    const wrap = s => s.length > 1 ? '{' + s + '}' : s;
    if (tag === 'msub' && kids.length >= 2) return kids[0] + '_' + wrap(kids[1].trim());
    if (tag === 'msup' && kids.length >= 2) return kids[0] + '^' + wrap(kids[1].trim());
    if (tag === 'msubsup' && kids.length >= 3) return kids[0] + '_' + wrap(kids[1].trim()) + '^' + wrap(kids[2].trim());
    if (tag === 'mfrac' && kids.length >= 2) return '(' + kids[0].trim() + ')/(' + kids[1].trim() + ')';
    if (tag === 'msqrt' && kids.length >= 1) return 'sqrt(' + kids.join('').trim() + ')';
    if (tag === 'mroot' && kids.length >= 2) return 'root(' + kids[1].trim() + ',' + kids[0].trim() + ')';
    if (node.children.length) return kids.join('');
    return squash(node.textContent);
  }
  function codeToText(node) {
    if (node.nodeType === 3) return node.data;
    if (node.nodeType !== 1) return '';
    if (node.tagName === 'SUB' || node.tagName === 'SUP') {
      const s = squash(node.textContent);
      return s ? (node.tagName === 'SUB' ? '_' : '^') + (s.length > 1 ? '{' + s + '}' : s) : '';
    }
    let out = '';
    for (const c of node.childNodes) out += codeToText(c);
    return out;
  }
  function extractInlineText(n) {
    const tex = n.querySelector('annotation[encoding="application/x-tex"]')?.textContent
      || n.getAttribute('alttext') || n.getAttribute('data-latex')
      || n.querySelector('math[alttext]')?.getAttribute('alttext')
      || n.querySelector('[data-latex]')?.getAttribute('data-latex');
    if (tex && tex.trim()) return squash(tex);
    const mj2 = n.nextElementSibling;
    if (mj2?.matches?.('script[type^="math/tex"]') && mj2.textContent.trim()) return squash(mj2.textContent);
    if (n.tagName === 'IMG') return squash(n.getAttribute('alt') || '');
    const mathEl = n.matches('math') ? n : n.querySelector('math');
    if (mathEl) {
      const mt = squash(mathToText(mathEl));
      if (mt) return mt;
    }
    if (n.matches(inlineCode)) return squash(codeToText(n));
    const clone = n.cloneNode(true);
    clone.querySelectorAll('.MJX_Assistive_MathML,.katex-mathml,script,style').forEach(x => x.remove());
    return squash(clone.textContent);
  }
  function sanitizeInlineClone(node) {
    const clone = node.cloneNode(true);
    own.add(clone);
    if (clone.nodeType === 1) {
      clone.removeAttribute('id');
      clone.setAttribute('translate', 'no');
      for (const a of [...clone.attributes]) if (/^on/i.test(a.name)) clone.removeAttribute(a.name);
      clone.querySelectorAll('script').forEach(s => s.remove());
      clone.querySelectorAll('*').forEach(x => {
        own.add(x);
        x.removeAttribute('id');
        for (const a of [...x.attributes]) if (/^on/i.test(a.name)) x.removeAttribute(a.name);
      });
    }
    return clone;
  }
  function unmaskInlines(str, inlines) {
    if (!str || !inlines?.length) return str;
    const map = new Map(inlines.map(x => [x.token, x.tex]));
    return str.replace(/LUME\s*(9\d{3})/gi, (m, n) => map.get('LUME' + n) || m);
  }
  function renderTranslationContent(span, text, inlines) {
    if (!inlines?.length) { span.textContent = text; return; }
    const map = new Map(inlines.map(x => [x.token, x]));
    const parts = [];
    let last = 0;
    const re = /LUME\s*(9\d{3})/gi;
    let m;
    while ((m = re.exec(text))) {
      if (m.index > last) parts.push(document.createTextNode(text.slice(last, m.index)));
      const entry = map.get('LUME' + m[1]);
      if (entry?.node) parts.push(sanitizeInlineClone(entry.node));
      else parts.push(document.createTextNode(m[0]));
      last = re.lastIndex;
    }
    if (last < text.length) parts.push(document.createTextNode(text.slice(last)));
    span.replaceChildren(...parts);
  }

  // One unit per run of inline text. A nested list or paragraph starts a new run.
  function runs(el) {
    if (!el.isConnected || !inEnglish(el)) return [];
    const output = [];
    let text = '', anchor = null, inlines = [];
    function flush() {
      const english = squash(text);
      if (anchor && hasEnglish(english)) {
        const formulas = inlines.length ? Object.fromEntries(inlines.map(x => [x.token, x.tex])) : undefined;
        const sig = inlines.map(x => x.token + ':' + x.tex).join('|');
        output.push({text:english,anchor,inlines,formulas,sig});
      }
      text = ''; anchor = null; inlines = [];
    }
    function gather(n) {
      if (n.nodeType === 3) return n.data;
      if (n.nodeType !== 1 || own.has(n)) return '';
      if (isInlineToken(n)) {
        const tex = extractInlineText(n);
        if (!tex || inlines.length >= 40) return ' ';
        const token = 'LUME' + (9001 + inlines.length);
        inlines.push({token, tex, node: n});
        return ' ' + token + ' ';
      }
      if ((n.tagName === 'SUB' || n.tagName === 'SUP') && !n.querySelector('a')) {
        const s = squash(n.textContent);
        if (s.length >= 1 && s.length <= 12 && /(?:^|[\s([{-])(?:[A-Za-z\u0370-\u03ff]|\d+|[)\]}])$/.test(text)) {
          return (n.tagName === 'SUB' ? '_' : '^') + (s.length > 1 ? '{' + s + '}' : s);
        }
      }
      if (n.matches(blockers) || n.matches(boundary) || n.tagName === 'BR') return ' ';
      if (n instanceof HTMLElement && !visible(n) && getComputedStyle(n).display!=='contents') return ' ';
      let s = '';
      for (const c of n.childNodes) s += gather(c);
      return s;
    }
    function walk(parent) {
      for (const node of parent.childNodes) {
        if (own.has(node)) continue;
        if (node.nodeType === 1 && (node.matches(boundary) || node.matches('br,hr,pre,table,ul,ol,dl,figure,img'))) {
          flush(); continue;
        }
        if (node.nodeType === 1 && !isInlineToken(node) && !node.matches(blockers) &&
            (visible(node) || getComputedStyle(node).display === 'contents') &&
            node.querySelector('br,hr,pre,table,ul,ol,dl,figure,img,' + boundary)) {
          walk(node); continue;
        }
        const separate = node.nodeType === 1 && node.matches('nav a, menu a, [role="navigation"] a');
        if (separate) flush();
        const piece = gather(node);
        text += piece;
        if (piece.trim()) anchor = node;
        if (separate) flush();
      }
    }
    walk(el);
    flush();
    return output;
  }
  function removePart(p) {
    p.dead = true; p.host?.remove();
    tasks.delete(p); deferred.delete(p); failed.delete(p);
  }
  function discard(el) {
    const block = blocks.get(el);
    if (!block) return;
    block.parts.forEach(removePart);
    blocks.delete(el); watching.unobserve(el);
  }
  function update(el,live) {
    const items = runs(el);
    if (!items.length) { discard(el); return; }
    let block = blocks.get(el);
    if (!block) {
      block = {parts:[],near:false};
      blocks.set(el,block); watching.observe(el);
    }
    const previous = block.parts;
    block.parts = items.map(({text,anchor,inlines,formulas,sig},i) => {
      const old = previous[i];
      if (old && old.anchor === anchor && old.text === text && old.sig === sig && !old.dead) {
        old.inlines = inlines;
        if (!old.skip && old.host && !old.host.isConnected) {
          // Avoid an insertion/removal loop with frameworks that own the entire subtree.
          if (++old.rejected <= 2 && old.output) paint(old,old.output);
        }
        return old;
      }
      const part = {text,anchor,inlines,formulas,sig,owner:el,block,epoch:generation,errCount:0,rejected:0,changing:live && !!old};
      if (old) {
        // Keep the preceding translation readable while a stream grows.
        if (old.host && old.anchor === anchor && text.startsWith(old.text)) {
          part.host = old.host; old.host = null;
          hostParts.set(part.host,part); part.host.title = '正在翻译新增内容';
        }
        removePart(old);
      }
      tasks.add(part);
      return part;
    });
    previous.slice(items.length).forEach(removePart);
    schedule(); report();
  }
  function touch(el,live = false) {
    if (!el || !el.isConnected || el.closest('[data-lume]')) return;
    const now = performance.now();
    const st = dirty.get(el) || {first:now};
    st.live ||= live;
    st.when = st.live ? Math.min(now+170, st.first+460) : now;
    dirty.set(el,st);
    if (!checking) checking = setTimeout(commit,24);
  }
  function commit() {
    checking = 0;
    const start = performance.now();
    for (const [el,st] of dirty) {
      if (start < st.when) continue;
      dirty.delete(el); update(el,st.live);
      if (performance.now() - start > 9) break;
    }
    if (dirty.size) checking = setTimeout(commit,35);
  }
  function scan(root) {
    if (!root?.isConnected || seenRoots.has(root) || root.closest(blockers)) return;
    seenRoots.add(root);
    const walker = document.createTreeWalker(root,NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,{
      acceptNode(n) {
        if (n.nodeType === 1) return own.has(n) || n.matches(blockers) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
        return /[a-z]{2}/i.test(n.data) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    jobs.push({walker,root});
    if (!nextScan) nextScan = setTimeout(scanSlice,0);
  }
  function scanSlice() {
    nextScan = 0;
    const start = performance.now();
    while (jobs.length) {
      const {root,walker} = jobs[0];
      const text = root.isConnected && walker.nextNode();
      if (!text) { seenRoots.delete(root); jobs.shift(); }
      else touch(owning(text));
      if (performance.now()-start > 8) { nextScan = setTimeout(scanSlice,12); break; }
    }
  }
  const mutations = new MutationObserver(records => {
    if (!active) return;
    let removed = false;
    for (const m of records) {
      if (own.has(m.target) || m.target.parentElement?.closest('[data-lume]')) continue;
      if (m.type!=='attributes' && (m.target.nodeType===1 ? m.target : m.target.parentElement)?.closest(blockers)) continue;
      if (m.type === 'attributes') {
        if (m.target.matches(blockers)) {
          for (const [el] of blocks) if (m.target.contains(el)) discard(el);
        } else scan(m.target);
        touch(owning(m.target));
      } else if (m.type === 'characterData') touch(owning(m.target),true);
      else {
        let relevant = false;
        for (const x of m.addedNodes) {
          if (own.has(x)) continue;
          relevant = true;
          if (x.nodeType === 1) scan(x);
        }
        for (const x of m.removedNodes) {
          if (own.has(x) && (!hostParts.get(x) || hostParts.get(x).dead || hostParts.get(x).skip)) continue;
          relevant = true;
          if (x.nodeType === 1) removed = true;
        }
        if (relevant) touch(owning(m.target),true);
      }
    }
    if (removed && !swept) swept = setTimeout(() => {
      swept = 0;
      for (const el of blocks.keys()) if (!el.isConnected) discard(el);
      report();
    },200);
    if (!scholarly && isAcademic()) scholarly = true;
    route();
  });
  const watching = new IntersectionObserver(entries => {
    for (const e of entries) {
      const b = blocks.get(e.target);
      if (b) { b.near = e.isIntersecting; b.observed = true; }
    }
    schedule();
  }, {rootMargin:'150% 50% 200% 50%'});

  function report() {
    if (!topLevel || reporting) return;
    reporting = setTimeout(() => {
      reporting = 0;
      let total=0, done=0, refined=0;
      for (const b of blocks.values()) for (const p of b.parts) {
        if (p.skip) continue;
        total++; if (p.output) done++; if (p.output?.quality==='ai') refined++;
      }
      quietly('status',{info:{total,done,refined,academic:scholarly}});
      if (ball) ball.title = ballTitle(total,done);
    },300);
  }
  function reading(p) {
    const hovered = p.owner.matches(':hover,:focus-within') && p.owner !== document.body;
    const sel = getSelection();
    if (hovered || (sel && !sel.isCollapsed && sel.containsNode(p.owner,true))) return true;
    const r = p.owner.getBoundingClientRect();
    return r.height < innerHeight && r.top < innerHeight*.4 && r.bottom > innerHeight*.4;
  }
  function protectScroll(el,fn) {
    const above = el.getBoundingClientRect().bottom <= 0;
    const mark = above && document.elementFromPoint(innerWidth*.47,innerHeight*.35);
    const y = mark && mark.getBoundingClientRect().top;
    fn();
    if (mark && mark !== document.body && mark !== document.documentElement) {
      const shift = mark.getBoundingClientRect().top - y;
      if (Math.abs(shift) > 1) scrollBy({top:shift,behavior:'instant'});
    }
  }
  function isDarkContext(el) {
    try {
      const m = getComputedStyle(el).color.match(/\d+(?:\.\d+)?/g);
      if (!m || m.length < 3) return false;
      return (Number(m[0]) * .299 + Number(m[1]) * .587 + Number(m[2]) * .114) > 155;
    } catch { return false; }
  }
  function resolveZhColor(el) {
    const base = config?.settings?.zhColor || '#3a5a78';
    return isDarkContext(el) ? `color-mix(in srgb,${base} 38%,#d8e6f5 62%)` : base;
  }
  function applyZhStyle(span, owner, textLen, isButton) {
    const col = resolveZhColor(owner);
    span.style.setProperty('color', col, 'important');
    if (!isButton && textLen >= 24) {
      span.style.setProperty('border-left', `2px solid color-mix(in srgb,${col} 28%,transparent)`, 'important');
      span.style.setProperty('padding-left', '.58em', 'important');
    } else {
      span.style.removeProperty('border-left');
      span.style.removeProperty('padding-left');
    }
  }
  function paint(p,result,immediate = false) {
    if (!valid(p) || p.skip || !result?.text || fine(p.output) && !fine(result)) return;
    if (!immediate && squash(result.text).toLowerCase() === squash(p.text).toLowerCase()) {
      p.skip = true; p.host?.remove(); report(); return;
    }
    if (!immediate && (p.output?.quality==='manual' || p.overridden)) return;
    if (!immediate && p.output && p.host?.isConnected && fine(result) && reading(p)) {
      p.pending = result; deferred.add(p);
      p.host.title = '精翻已就绪 · 离开当前段落后更新';
      updateBadge(p);
      return;
    }
    const owner = p.owner;
    deferred.delete(p); p.pending = null;
    let span = p.host;
    if (!span) {
      span = document.createElement('span'); own.add(span); hostParts.set(span,p); p.host = span;
      span.lang = 'zh-Hans'; span.dir = 'auto'; span.translate = false;
      span.setAttribute('data-lume','translation');
      span.style.cssText = [
        'all:revert','box-sizing:border-box','display:block','position:static','float:none',
        'font-family:system-ui,-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Segoe UI Variable","Microsoft YaHei UI","Microsoft YaHei",sans-serif','font-style:normal',
        'font-size:.9em','font-weight:400','line-height:1.62','text-decoration:none','text-indent:0',
        'text-align:inherit','text-transform:none','letter-spacing:normal','white-space:normal',
        'word-break:normal','overflow-wrap:anywhere','margin:.22em 0 .34em','user-select:text'
      ].map(rule => rule+'!important;').join('');
    }
    const isHeading = owner.matches('h1,h2,h3,h4,h5,h6,[role="heading"]');
    const isButton = !p.outside && !isHeading && (owner.matches(control) || owner.closest('nav,[role="navigation"],button') ||
      (p.anchor.nodeType === 1 && p.anchor.matches('a') && p.text.length < 28 &&
       !owner.matches('p,li,dd,dt,blockquote,article,section') && owner.getBoundingClientRect().height < 48));
    applyZhStyle(span, owner, p.text.length, isButton);
    const before = isButton && owner.getBoundingClientRect();
    protectScroll(owner,() => {
      renderTranslationContent(span, result.text, p.inlines);
      span.dataset.lumeQuality = result.quality || 'quick';
      span.title = qualityName(result) + (result.cached ? ' · 已缓存' : '') + ' · 选中文字查看更多操作';
      if (!span.isConnected) {
        if (p.outside) owner.after(span);
        else p.anchor.after(span);
      }
      if (isButton && (owner.scrollWidth > owner.clientWidth+2 || owner.scrollHeight > owner.clientHeight+2 ||
        owner.getBoundingClientRect().height > before.height+3 || owner.getBoundingClientRect().width > before.width+3)) {
        p.skip = true; span.remove();
      }
    });
    p.output = result; updateBadge(p); report();
  }
  function flushDeferred() {
    for (const p of deferred) {
      if (!valid(p)) deferred.delete(p);
      else if (!reading(p)) paint(p,p.pending,true);
    }
  }
  function eligible(p) {
    if (!valid(p) || !inEnglish(p.owner)) return false;
    const st = getComputedStyle(p.owner);
    if (!visible(p.owner)) return false;
    const clamp = st.whiteSpace === 'nowrap' || st.textOverflow === 'ellipsis' || Number(st.webkitLineClamp)>0;
    const row = /flex/.test(st.display) && !st.flexDirection.startsWith('column');
    const controlLike = p.owner.closest(control) || p.anchor.nodeType === 1 && p.anchor.matches('nav a');
    if (row || /grid/.test(st.display) || controlLike && (clamp || p.owner.clientHeight < parseFloat(st.fontSize)*2.4)) {
      p.skip = true; tasks.delete(p); report(); return false;
    }
    p.outside = clamp;
    return true;
  }
  function optionsFor(p,phase,force=false) {
    // Never copy arbitrary surrounding text into a prompt. Reuse only visible source runs
    // vetted by the same extraction rules and scoped to a single article/section.
    if (p.context===undefined) {
      const scope=p.owner.closest('article,section');
      const heading=scope?.querySelector('h1,h2');
      const prev=scope && p.owner.previousElementSibling;
      const source=el => el && el!==p.owner && visible(el) && inEnglish(el) && !dirty.has(el) ?
        blocks.get(el)?.parts.filter(valid).map(v=>unmaskInlines(v.text,v.inlines)).join(' ') : '';
      p.context = [source(heading)?.slice(0,120),prev!==heading && source(prev)?.slice(-320)].filter(Boolean).join('\n');
    }
    const picked = (phase === 'refine' || scholarly || config?.mode === 'academic') ? pickDocTerms(p.text) : undefined;
    return {text:p.text, academic:scholarly, priority:p.priority??0, phase, force, context:p.context, ...(p.formulas?{formulas:p.formulas}:{}), ...(picked?{docTerms:picked}:{})};
  }
  function fail(p,stage) {
    if (!valid(p) || fine(p.output)) return;
    p.failedStage = stage;
    p.retryAt = Date.now()+ Math.min(240000,12000 * 2**Math.min(p.errCount++,5));
    failed.add(p);
    if (p.host) { p.host.title = '已保留初译 · 精翻服务恢复后会重试'; updateBadge(p); }
    report();
  }
  async function translate(p,phase) {
    if (phase === 'refine') { refining++; p.isRefining = true; }
    else { executing++; p.isQuick = true; }
    try {
      const result = await send('translate',optionsFor(p,phase));
      if (!valid(p)) return;
      if (!result.text) throw new Error('空译文');
      if (result.learned?.length) recordDocTerms(result.learned);
      if (p.pending && !fine(result)) return;
      paint(p,result);
      if (fine(result)) { failed.delete(p); updateBadge(p); }
      else if (phase === 'quick' && result.refine && !p.isRefining && !p.skip && !failed.has(p)) {
        const queueRefine=()=>{
          if (!valid(p) || fine(p.output) || p.pending || p.isRefining) return;
          p.nextPhase = 'refine'; tasks.add(p); schedule();
        };
        if (p.changing) setTimeout(queueRefine,680);
        else queueRefine();
      }
    } catch {
      if (phase !== 'quick' || !p.output && !p.pending && !p.isRefining) fail(p,phase);
    } finally {
      if (p.epoch === generation) {
        if (phase === 'refine') { refining--; p.isRefining = false; }
        else { executing--; p.isQuick = false; }
        schedule();
      }
    }
  }
  function retry(force = false) {
    if (!active) return;
    for (const p of failed) if (force || Date.now() >= p.retryAt) {
      failed.delete(p);
      if (valid(p)) { p.nextPhase = p.output ? p.failedStage : 'quick'; tasks.add(p); }
    }
    if (force) for (const b of blocks.values()) for (const p of b.parts) {
      if (!p.skip && !p.isQuick && !p.isRefining && !p.pending && !fine(p.output) && (!p.output||p.output.refine)) {
        p.nextPhase = p.output && config.mode !== 'fast' ? 'refine' : 'quick'; tasks.add(p);
      }
    }
    schedule();
  }
  function schedule() {
    if (pumping || !active || !tasks.size) return;
    pumping = setTimeout(pump,document.hidden ? 360 : 16);
  }
  function pump() {
    pumping = 0;
    const channels = poolChannels();
    const maxRefine = channels >= 2 ? Math.min(12, Math.max(3, channels * 2)) : 3;
    const maxTotal = channels >= 2 ? Math.min(16, Math.max(7, maxRefine + 4)) : 7;
    const maxDirect = channels >= 2 ? Math.min(8, Math.max(2, channels * 2)) : 2;
    if (!active || executing + refining >= (document.hidden ? 1 : maxTotal)) return;
    const candidates = [];
    for (const p of tasks) {
      if (!valid(p) || p.skip) { tasks.delete(p); continue; }
      const r = p.owner.getBoundingClientRect();
      const onScreen = r.bottom > 0 && r.top < innerHeight;
      if (!p.block.near && !onScreen) continue;
      p.priority = document.hidden ? 2 : (onScreen ? 0 : 1);
      p.distance = r.top >= 0 ? r.top : Math.max(0,-r.bottom) + innerHeight*.8;
      candidates.push(p);
    }
    candidates.sort((a,b) => a.priority-b.priority || a.distance-b.distance);
    if (!candidates.length && tasks.size && blocks.size<100 && !document.hidden && document.querySelector('article')) {
      for (const p of tasks) if (p.owner.closest('article')) { p.priority = 2; candidates.push(p); }
    }
    for (const p of candidates) {
      const max = document.hidden || p.priority === 2 ? 1 : p.priority === 1 ? Math.min(maxTotal, 3 + Math.floor(channels / 2)) : maxTotal;
      if (executing + refining >= max) break;
      const phase = p.nextPhase || 'quick';
      if (phase === 'refine' && refining>=maxRefine || phase === 'quick' && executing>=5 || !eligible(p)) continue;
      p.nextPhase = null;
      tasks.delete(p);
      translate(p,phase);
      if (phase === 'quick' && !p.changing && p.text.length>24 && !terms.has(p.text.toLowerCase()) && p.priority===0 && refining<maxDirect && executing+refining<maxTotal &&
          (config.mode === 'academic' || config.mode === 'smart' && scholarly) && !config.localOnly &&
          config.settings.providers?.some(s=>s.enabled && s.auto && s.type==='openai')) {
        translate(p,'refine');
      }
    }
  }

  // The reader layer is isolated from page styles. All page and model text is rendered as text.
  let overlay, shadow, ball, menu, tools, imageButton, imageTarget, tip;
  let gesture, ballY = .60, tooltipDelay, selectionDelay, toolVersion = 0, pointerDown = false;
  let terms = new Map(), termPattern, docTerms = new Map();
  function recordDocTerms(learned) {
    for (const [en, zh] of learned) {
      if (!en || !zh || docTerms.size >= 80) continue;
      const k = en.toLowerCase();
      if (!terms.has(k) && !docTerms.has(k)) docTerms.set(k, {k: en, v: zh});
    }
  }
  function pickDocTerms(text) {
    if (!docTerms.size) return;
    const lower = text.toLowerCase(), out = {};
    let count = 0;
    for (const [k, {k: orig, v}] of docTerms) {
      if (lower.includes(k)) { out[orig] = v; if (++count >= 25) break; }
    }
    return count ? out : undefined;
  }
  const css = [
    ':host{--ink:#202b3e;--muted:#596880;--blue:#0e7490;--line:#2c426a1e;--paper:#fafcfff7;--tint:#0e749015;--light:#ffffffc0;--glass:#f8faffc9;color-scheme:light}',
    '@media(prefers-color-scheme:dark){:host{--ink:#f4f7ff;--muted:#afbad0;--blue:#7dd3fc;--line:#d7e3ff26;--paper:#161e2afa;--tint:#7dd3fc23;--light:#ffffff21;--glass:#161e2adc;color-scheme:dark}}',
    '*{box-sizing:border-box;letter-spacing:0;font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif}',
    '[hidden]{display:none!important}button{display:flex;align-items:center;justify-content:center;gap:7px;font:inherit;font-size:13px;font-weight:500;line-height:1.2;color:inherit;border:0;cursor:pointer;background:transparent;padding:9px 10px;min-height:33px;border-radius:10px;white-space:nowrap;transition:background .16s,transform .16s;appearance:none}',
    'button:hover{color:var(--blue);background:var(--tint);transform:translateY(-1px)}button:active{transform:scale(.95)}button:focus-visible{outline:2px solid var(--blue);outline-offset:-2px}button:disabled{cursor:progress;opacity:.55;transform:none}',
    '.glass{position:fixed;z-index:2147483647;pointer-events:auto;user-select:none;text-align:left;max-width:calc(100vw - 16px);color:var(--ink);padding:6px;font:13px/1.5 system-ui,"Microsoft YaHei",sans-serif;border:1px solid var(--line);border-radius:17px;background:var(--paper);box-shadow:inset 0 1px var(--light),0 4px 12px #1523430d,0 14px 42px #15234325;animation:appear .14s ease-out}',
    '@supports(backdrop-filter:blur(5px)){.glass{background:radial-gradient(130px 80px at var(--mx,85%) var(--my,0px),var(--light),transparent),var(--glass);backdrop-filter:blur(32px) saturate(160%)}}',
    '@keyframes appear{from{opacity:0;transform:translateY(3px)}to{opacity:1;transform:translateY(0)}}',
    '.orb{touch-action:none;position:fixed;right:15px;width:40px;height:40px;padding:0;border-radius:50%;background:#0e7490;color:white;border:1px solid #ffffff86;box-shadow:inset 0 2px 5px #ffffff48,0 4px 12px #15376742;opacity:.85;transition:transform .18s,opacity .18s}',
    '.orb:hover,.orb[aria-expanded=true]{background:#0e7490;color:white;opacity:1;transform:scale(1.07)}.orb:hover:active{cursor:grabbing;transform:scale(.97)}.orb.off{background:#677389}.orb:focus-visible{outline:3px solid var(--blue);outline-offset:3px}',
    '.menu{width:218px;max-height:calc(100vh - 16px);overflow:auto}.menu button{justify-content:flex-start;width:100%;padding:9px 12px;gap:12px}.menu .header{font-size:15px;font-weight:650;display:flex;align-items:center;justify-content:space-between;padding:7px 11px 9px}.caption{font-size:12px;font-weight:450;color:var(--muted);line-height:1.5}.header .caption{color:var(--blue)}',
    'hr{border:0;margin:4px 7px;border-top:1px solid var(--line)}',
    '.action{display:flex;align-items:center;gap:1px;flex-wrap:wrap;justify-content:center}.action button:first-child{color:var(--blue);background:var(--tint)}.action button:first-child:hover{background:var(--line)}',
    '.tools{max-width:min(425px,calc(100vw - 20px));max-height:calc(100vh - 30px);overflow:auto;overscroll-behavior:contain}.result{width:355px;max-width:100%;word-break:break-word;white-space:pre-wrap;line-height:1.65;font-size:14px;user-select:text;padding:10px 9px 5px;margin-top:5px;border-top:1px solid var(--line);cursor:text}.result .caption{display:block;margin-bottom:6px;overflow-wrap:anywhere}.result .note{color:var(--muted);font-size:12px;margin-top:6px}.icon{width:27px;min-height:30px;padding:0;color:var(--muted)}',
    '.result-text{animation:appear .16s ease-out}',
    '.busy{color:var(--blue);background:var(--tint);opacity:.88}.lume-ring{width:13px;height:13px;border:2px solid color-mix(in srgb,var(--blue) 28%,transparent);border-top-color:var(--blue);border-radius:50%;animation:lume-spin .75s linear infinite;flex:none}',
    '.loading-box{display:grid;gap:8px;padding:4px 0}.loading-row{display:flex;align-items:center;gap:8px;color:var(--blue);font-size:13px;font-weight:500}.skeleton{height:10px;border-radius:5px;background:linear-gradient(90deg,var(--tint) 25%,var(--line) 50%,var(--tint) 75%);background-size:200% 100%;animation:lume-shimmer 1.2s ease-in-out infinite}.skeleton.short{width:68%}',
    '@keyframes lume-spin{to{transform:rotate(360deg)}}@keyframes lume-shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}',
    '.tip{padding:8px 13px;pointer-events:none;border-radius:12px;max-width:min(320px,calc(100vw - 20px));overflow-wrap:anywhere}.tip b{font-weight:600;margin-right:9px;color:var(--blue)}.picture{font-size:12px;font-weight:600;min-height:32px;padding:8px 13px;border-radius:17px}.picture:hover{background:var(--paper)}',
    '.dict-tools{max-width:min(470px,calc(100vw - 20px))}',
    '.dict-result{width:430px;max-width:100%;padding:10px 10px 8px!important;user-select:text}',
    '.dict-head{display:flex;align-items:flex-start;gap:10px;padding:2px 2px 9px;border-bottom:1px solid var(--line)}',
    '.dict-word{font-size:25px;line-height:1.15;font-weight:700;letter-spacing:-.01em;overflow-wrap:anywhere}',
    '.dict-phonetic{display:flex;flex-wrap:wrap;gap:8px;margin-top:5px;color:var(--muted);font-size:13px}',
    '.dict-say{min-width:30px;min-height:30px;padding:0;border-radius:50%;color:var(--blue);background:var(--tint);flex:none}',
    '.dict-summary{margin:10px 0 2px;font-size:14px;line-height:1.65;color:var(--ink)}',
    '.dict-tags{display:flex;flex-wrap:wrap;gap:5px;margin-top:7px}',
    '.dict-tag{font-size:11px;line-height:1.3;padding:2px 6px;border:1px solid var(--line);border-radius:99px;color:var(--muted)}',
    '.dict-section{margin-top:12px;padding-top:10px;border-top:1px solid var(--line)}',
    '.dict-section h4{margin:0 0 7px;font-size:12px;font-weight:650;color:var(--blue);letter-spacing:.02em}',
    '.dict-sense{display:flex;gap:8px;margin:0 0 6px;font-size:13.5px;line-height:1.6}',
    '.dict-pos{flex:none;color:var(--muted);font-size:12px;min-width:32px;padding-top:1px}',
    '.dict-trans{min-width:0;overflow-wrap:anywhere}',
    '.dict-phrase{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);gap:10px;padding:6px 0;border-bottom:1px dashed var(--line);font-size:13px;line-height:1.5}',
    '.dict-phrase:last-child{border-bottom:0}',
    '.dict-phrase b{font-weight:600;color:var(--ink);overflow-wrap:anywhere}',
    '.dict-phrase span{color:var(--muted);overflow-wrap:anywhere}',
    '.dict-example{margin:5px 0 0;padding:7px 9px;border-radius:8px;background:var(--tint);font-size:12px;line-height:1.55}',
    '.dict-example b{display:block;font-weight:550;color:var(--ink)}',
    '.dict-example span{display:block;color:var(--muted);margin-top:2px}',
    '.dict-source{font-size:11px;color:var(--muted);line-height:1.55;margin-top:10px}',
    '.dict-source button{font-size:11px;min-height:24px;padding:3px 6px;margin-left:4px}',
    '.dict-entry{min-width:0}',
    '@media(max-width:380px){.dict-phrase{grid-template-columns:1fr;gap:2px}}',
    '@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}'
  ].join('');
  const paths = {
    pause:'M8 5v14 M16 5v14',start:'M6 4l13 8-13 8Z',panel:'M4 3h16q2 0 2 2v14q0 2-2 2H4q-2 0-2-2V5q0-2 2-2M15 3v18',
    translate:'M3 6h11M8 3v3m4 0q-2 8-9 11m2-8q1 3 6 6m2 5 4-11 4 11m-6-3h5',
    settings:'M3 6h5m4 0h9M3 17h10m4 0h4M8 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
    hide:'M3 3l18 18M4 8l-2 4q4 7 10 7l4-1M8 6q9-3 14 6l-2 4M9 9a4 4 0 0 0 6 6',
    close:'M6 6l12 12M18 6L6 18', retry:'M3 11a9 9 0 1 1 2.5 7M3 4v7h7',
    ocr:'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M8 8h8m-4 0v8'
  };
  function element(tag,cls='',text='') {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true');
    svg.setAttribute('width',name==='lume'?24:16); svg.setAttribute('height',name==='lume'?24:16);
    if (name==='lume') {
      for (const [d,c] of [['M2 3l9 3.5v15L2 18z M22 3l-9 3.5v15l9-3.5Z','#cbe5ff'],['M2 3l9 3.5v3L2 6z M22 3l-9 3.5v3l9-3.5Z','#fff']]) {
        const p=document.createElementNS(ns,'path'); p.setAttribute('d',d); p.setAttribute('fill',c); svg.append(p);
      }
    } else {
      const p = document.createElementNS(ns,'path');
      for (const [k,v] of Object.entries({d:paths[name],fill:'none',stroke:'currentColor','stroke-width':1.8,'stroke-linejoin':'round','stroke-linecap':'round'})) p.setAttribute(k,v);
      svg.append(p);
    }
    return svg;
  }
  function button(label,action,glyph,cls='') {
    const b = element('button',cls,label);
    b.type = 'button';
    if (glyph) b.prepend(icon(glyph));
    b.addEventListener('mousedown',e=>e.preventDefault());
    b.addEventListener('click',e=>{ if (e.isTrusted) action(e); });
    return b;
  }
  const clamp = (v,max) => Math.max(8,Math.min(v,max-8));
  function place(n,box) {
    n.hidden=false;
    const rect = n.getBoundingClientRect();
    const x = clamp((box.left+box.right-rect.width)/2,innerWidth-rect.width);
    const y = box.bottom+rect.height+14 > innerHeight && box.top-rect.height > 14 ?
      box.top-rect.height-10 : clamp(box.bottom+9,innerHeight-rect.height);
    n.style.left = x+'px'; n.style.top = y+'px';
  }
  function createLayer() {
    if (overlay) return;
    overlay = element('span'); overlay.setAttribute('data-lume','controls'); own.add(overlay);
    overlay.translate = false; overlay.lang='zh-Hans'; overlay.dir='ltr';
    overlay.style.cssText = 'all:initial!important;display:block!important;letter-spacing:0!important;position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483647!important';
    shadow = overlay.attachShadow({mode:'open'});
    const style = element('style','',css);
    menu = element('div','menu glass');
    tools = element('div','tools glass'); tools.setAttribute('role','toolbar'); tools.setAttribute('aria-label','elctranslate 阅读工具');
    tip = element('div','tip glass');
    imageButton=button('翻译图片',()=>readImage(imageTarget),'ocr','picture glass');
    ball = button('',()=>{ if (!dragged) showMenu(); dragged=false; },'lume','orb glass');
    ball.setAttribute('aria-label','elctranslate 翻译菜单'); ball.setAttribute('aria-expanded','false');
    for (const n of [tip,menu,tools,imageButton,ball]) n.hidden=true;
    shadow.append(style,ball,menu,tools,tip,imageButton);
    document.documentElement.append(overlay);
    shadow.addEventListener('pointermove',e=>{
      const glass=e.target.closest('.glass');
      if (!glass || glass===ball) return;
      const r=glass.getBoundingClientRect();
      glass.style.setProperty('--mx',e.clientX-r.left+'px'); glass.style.setProperty('--my',e.clientY-r.top+'px');
    });
    ball.onpointerdown = e=>{
      if (e.button!==0) return;
      dragged=false; gesture=e.clientY;
      ball.setPointerCapture(e.pointerId);
    };
    ball.onpointermove=e=>{
      if (gesture==null || !dragged && Math.abs(gesture-e.clientY)<5) return;
      dragged=true;
      closeMenu(); ballY=e.clientY/innerHeight; moveBall();
    };
    ball.onlostpointercapture=()=>{
      gesture=null;
      if (dragged) quietly('save',{patch:{ballY:Math.round(Math.max(.05,Math.min(.95,ballY))*1000)/1000}});
    };
    for (const name of ['mousedown','mouseup','click','dblclick','pointerdown','pointerup']) shadow.addEventListener(name,e=>e.stopPropagation());
    moveBall();
  }
  let dragged = false;
  function moveBall() {
    if (!ball) return;
    ball.style.top=clamp(ballY*innerHeight-20,innerHeight-40)+'px';
  }
  const ballTitle = (total,done) => 'elctranslate · '+(active ? (total? '已翻译 '+done+' / '+total+' 段' : '双语阅读') : '已暂停')+' · 拖动调整位置';
  function refreshBall() {
    if (!config) return;
    if (config.disabled) { overlay?.remove(); return; }
    createLayer();
    if (!overlay.isConnected) document.documentElement.append(overlay);
    if (gesture == null && Number.isFinite(config.settings?.ballY)) {
      ballY = Math.max(.05, Math.min(.95, config.settings.ballY));
      moveBall();
    }
    ball.hidden=!topLevel || !config.settings.ball || config.disabled || config.settings.sites?.[config.site]==='off';
    ball.classList.toggle('off',!active); ball.title=ballTitle();
    if (ball.hidden) closeMenu();
    report();
  }
  function closeMenu() {
    if (menu) menu.hidden=true;
    ball?.setAttribute('aria-expanded','false');
  }
  function showMenu() {
    if (!menu.hidden) return closeMenu();
    closeTools();
    ball.setAttribute('aria-expanded','true');
    const label = !active ? '本页已暂停' : config.localOnly ? '仅本地' :
      config.mode==='fast' ? '极速' : config.mode==='academic' || scholarly ? '学术' : '智能';
    const header=element('div','header','elctranslate');
    header.append(element('span','caption',label));
    const action=(name,fn,ico)=>button(name,()=>{closeMenu();fn();},ico);
    menu.replaceChildren(header,element('hr'),
      action(active?'恢复本页原文':'翻译本页',()=>quietly('scope',{scope:'page',enabled:!active}).then(refresh),active?'pause':'start'),
      action('打开阅读侧栏',()=>quietly('panel'),'panel'));
    if (active && failed.size) menu.append(action('重试未完成的 '+failed.size+' 段',()=>retry(true),'retry'));
    menu.append(element('hr'),action('翻译设置',()=>quietly('settings'),'settings'),
      action('隐藏悬浮球',()=>{ ball.hidden=true; quietly('save',{patch:{ball:false}}); },'hide'));
    menu.hidden=false;
    const r=ball.getBoundingClientRect();
    menu.style.right = innerWidth < 296 ? '8px' : '67px';
    menu.style.top = clamp(r.top-menu.offsetHeight/2+20,innerHeight-menu.offsetHeight)+'px';
  }
  let slowTimer=0;
  function closeTools() {
    toolVersion++; clearTimeout(tooltipDelay); clearTimeout(slowTimer);
    if (tools) tools.hidden=true;
    if (tip) tip.hidden=true;
  }
  function openTools(box,labels,opts={}) {
    closeMenu(); closeTools();
    const version=toolVersion;
    const ops=element('div','action');
    const result=element('div','result'+(opts.dict?' dict-result':'')); result.hidden=true; result.setAttribute('aria-live','polite');
    tools.classList.toggle('dict-tools',!!opts.dict);
    let operation=0;
    function render(value,heading,note) {
      if (version!==toolVersion) return;
      clearTimeout(slowTimer);
      result.replaceChildren();
      if (heading) result.append(element('span','caption',heading));
      if (value && value.nodeType) result.append(value);
      else result.append(element('div','result-text',value));
      if (note) result.append(element('div','note',note));
      result.hidden=false; place(tools,box);
    }
    render.loading=(statusText,heading)=>{
      if (version!==toolVersion) return;
      clearTimeout(slowTimer);
      result.replaceChildren();
      if (heading) result.append(element('span','caption',heading));
      const boxEl=element('div','loading-box');
      const row=element('div','loading-row');
      const ring=element('span','lume-ring'); ring.setAttribute('aria-hidden','true');
      const label=element('span','',statusText);
      row.append(ring,label);
      boxEl.append(row,element('div','skeleton'),element('div','skeleton short'));
      result.append(boxEl);
      result.hidden=false; place(tools,box);
      slowTimer=setTimeout(()=>{
        if (version===toolVersion && label.isConnected) label.textContent='AI 正在深入组织解释内容，请稍候…';
      },2800);
    };
    for (const [label,fn] of labels) ops.append(button(label,async e=>{
      const op = ++operation;
      const show=(...args)=>{ if (op===operation) render(...args); };
      show.loading=(...args)=>{ if (op===operation) render.loading(...args); };
      const b=e.currentTarget;
      const ring=element('span','lume-ring'); ring.setAttribute('aria-hidden','true');
      try {
        b.disabled=true; b.classList.add('busy'); b.prepend(ring);
        await fn(show);
      } catch (err) { show(err.message || '请稍后重试','暂时无法完成'); }
      finally { clearTimeout(slowTimer); ring.remove(); b.classList.remove('busy'); b.disabled=false; }
    }));
    const dismiss=button('',closeTools,'close','icon'); dismiss.setAttribute('aria-label','关闭');
    ops.append(dismiss);
    tools.replaceChildren(ops,result); place(tools,box);
    return render;
  }
  async function copy(txt,show) {
    try {
      await navigator.clipboard.writeText(txt);
      show('已复制到剪贴板');
    } catch {
      show(txt,'浏览器未允许写入剪贴板，请手动复制');
    }
  }
  const truncate = (s,limit=170)=>s.length>limit ? s.slice(0,limit)+'…' : s;
  function speakWord(text){
    if(!('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    const utterance=new SpeechSynthesisUtterance(text);
    utterance.lang=/[\u4e00-\u9fff]/.test(text)?'zh-CN':'en-US';
    utterance.rate=.9;
    speechSynthesis.speak(utterance);
  }
  function dictionarySection(title){
    const section=element('div','dict-section');
    section.append(element('h4','',title));
    return section;
  }
  function renderDictionaryEntry(entry){
    const wrap=element('div','dict-entry');
    const head=element('div','dict-head');
    const grow=element('div','grow');
    grow.append(element('div','dict-word',entry.word));
    const phonetic=element('div','dict-phonetic');
    if(entry.phonetic?.us) phonetic.append(element('span','','美 /'+entry.phonetic.us+'/'));
    if(entry.phonetic?.uk) phonetic.append(element('span','','英 /'+entry.phonetic.uk+'/'));
    if(phonetic.childNodes.length) grow.append(phonetic);
    head.append(grow);
    const say=button('',()=>speakWord(entry.word),'speaker','dict-say');
    say.title='朗读单词'; say.setAttribute('aria-label','朗读单词'); head.append(say);
    wrap.append(head);

    if(entry.summary?.length) wrap.append(element('div','dict-summary',entry.summary.join('；')));
    if(entry.examTypes?.length){
      const tags=element('div','dict-tags');
      for(const tag of entry.examTypes.slice(0,10)) tags.append(element('span','dict-tag',tag));
      wrap.append(tags);
    }

    if(entry.forms?.length){
      const section=dictionarySection('词形变化');
      for(const form of entry.forms){
        const row=element('div','dict-sense');
        row.append(element('span','dict-pos',''));
        row.append(element('div','dict-trans',form.name+'：'+form.value));
        section.append(row);
      }
      wrap.append(section);
    }

    if(entry.senses?.length){
      const groups=new Map();
      for(const sense of entry.senses){
        const pos=sense.pos||'释义';
        if(!groups.has(pos)) groups.set(pos,[]);
        groups.get(pos).push(sense);
      }
      for(const [pos,list] of groups){
        const section=dictionarySection(pos==='释义'?'详细释义':pos+' 详细释义');
        for(const sense of list){
          const row=element('div','dict-sense');
          row.append(element('span','dict-pos',sense.detailPos||''));
          row.append(element('div','dict-trans',sense.trans));
          section.append(row);
        }
        wrap.append(section);
      }
    }

    if(entry.phrases?.length){
      const section=dictionarySection('短语与搭配');
      for(const phrase of entry.phrases.slice(0,30)){
        const row=element('div','dict-phrase');
        row.append(element('b','',phrase.en));
        row.append(element('span','',phrase.zh));
        section.append(row);
      }
      wrap.append(section);
    }

    const examples=[]; const seenExamples=new Set();
    const addExample=example=>{
      if(!example?.en||!example?.zh||seenExamples.has(example.en)) return;
      seenExamples.add(example.en); examples.push(example);
    };
    for(const example of entry.examples||[]) addExample(example);
    for(const sense of entry.senses||[]) for(const example of sense.examples||[]) addExample(example);
    if(examples.length){
      const section=dictionarySection('双语例句');
      for(const example of examples.slice(0,6)){
        const box=element('div','dict-example');
        box.append(element('b','',example.en));
        box.append(element('span','',example.zh));
        section.append(box);
      }
      wrap.append(section);
    }

    if(entry.synonyms?.length){
      const section=dictionarySection('同义词');
      for(const group of entry.synonyms.slice(0,6)){
        const row=element('div','dict-sense');
        row.append(element('span','dict-pos',group.pos||''));
        const text=group.words.join('、')+(group.translation?' — '+group.translation:'');
        row.append(element('div','dict-trans',text));
        section.append(row);
      }
      wrap.append(section);
    }

    if(entry.related?.length){
      const section=dictionarySection('派生词 / 相关词');
      for(const group of entry.related.slice(0,6)){
        for(const word of group.words.slice(0,8)){
          const row=element('div','dict-sense');
          row.append(element('span','dict-pos',group.pos||''));
          row.append(element('div','dict-trans',word.word+(word.translation?'：'+word.translation:'')));
          section.append(row);
        }
      }
      wrap.append(section);
    }

    if(entry.englishDefinitions?.length){
      const section=dictionarySection('英文释义');
      for(const group of entry.englishDefinitions.slice(0,6)){
        for(const definition of group.definitions.slice(0,5)){
          const row=element('div','dict-sense');
          row.append(element('span','dict-pos',group.pos||''));
          row.append(element('div','dict-trans',definition));
          section.append(row);
        }
      }
      wrap.append(section);
    }

    if(entry.etymology){
      const section=dictionarySection('词源');
      section.append(element('div','dict-trans',entry.etymology));
      wrap.append(section);
    }

    const source=element('div','dict-source');
    source.append(document.createTextNode('来源：'+(entry.source||'有道词典')+' · 结果会缓存在本机 · '));
    source.append(button('独立页打开',()=>quietly('dictionaryPage',{word:entry.word}),'panel',''));
    wrap.append(source);
    return wrap;
  }
  function selectAction() {
    const sel=getSelection();
    if (!active || pointerDown || !sel?.rangeCount || sel.isCollapsed || !sel.anchorNode) return;
    const range=sel.getRangeAt(0);
    const owner=owning(sel.anchorNode);
    if (!owner || !inEnglish(owner) || sel.anchorNode.getRootNode() !== document) return;
    const begin=sel.anchorNode.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode;
    const translated=hostParts.get(begin.closest('[data-lume="translation"]'));
    const inInlineFormula = !!begin.closest(inlineMath + ',' + inlineCode);
    if ((!translated && !inEnglish(begin) && !inInlineFormula) || document.activeElement?.matches('textarea,input,[role="textbox"]')) return;
    // Ranges can cross hidden notes, code or editable fields. Select text from rendered
    // text nodes only, even when the browser's range includes hidden sibling elements.
    function extractRange(){
      const root=range.commonAncestorContainer;
      const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,{
        acceptNode(n) {
          if (n.nodeType === 1) {
            if (isInlineToken(n)) return range.intersectsNode(n) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
            return own.has(n) || n.matches(blockers) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
          }
          return NodeFilter.FILTER_ACCEPT;
        }
      });
      let text='',n=root.nodeType===3?root:walker.nextNode();
      while(n && text.length<=12000){
        if (n.nodeType === 1) {
          const it = extractInlineText(n);
          if (it) text += it + ' ';
        } else if (range.intersectsNode(n) && n.parentElement && inEnglish(n.parentElement) && visible(n.parentElement)) {
          text+=n.data.slice(n===range.startContainer?range.startOffset:0,n===range.endContainer?range.endOffset:undefined)+' ';
        }
        n=walker.nextNode();
      }
      return squash(text);
    }
    const text=translated ? unmaskInlines(translated.text, translated.inlines) : extractRange();
    if (!text || text.length>12000 || !hasEnglish(text)) return;
    const part=translated || blocks.get(owner)?.parts.find(p=>p.text.includes(text) || unmaskInlines(p.text,p.inlines).includes(text));
    const boxes=range.getClientRects();
    const box=boxes[boxes.length-1] || range.getBoundingClientRect();
    if (box.width<=0) return;
    quietly('selection',{text});
    const options={text,academic:scholarly,priority:0};
    const quick=async show=>{
      show.loading('正在翻译…');
      const r=await send('translate',{...options,phase:'quick'});
      show(r.text,truncate(text),qualityName(r));
    };
    const glossary=terms.get(text.toLowerCase());
    const explain=async show=>{
      show.loading('正在结合上下文解释…',glossary ? text+' · '+glossary : '');
      const r=await send('translate',{...options,phase:'explain',context:unmaskInlines(part?.text||'',part?.inlines).slice(0,1100)});
      show(r.text,truncate(text));
    };
    const replace=async show=>{
      show.loading('正在重新翻译…');
      const r=await send('translate',part ? optionsFor(part,'refine',true) : {...options,phase:'refine',force:true});
      if (part && valid(part)) { part.overridden=true; paint(part,r,true); failed.delete(part); }
      show(unmaskInlines(r.text,part?.inlines),part?'段落译文已更新':'已重新翻译');
    };
    const bilingual=async show=>{
      let result=part && (part.text===text || unmaskInlines(part.text,part.inlines)===text) && (part.pending||part.output);
      if (!result) { show.loading('正在准备双语文本…'); result=await send('translate',{...options,phase:'quick'}); }
      await copy(text+'\n'+unmaskInlines(result.text,part?.inlines),show);
    };
    const dictionaryWord=text.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g,'').trim();
    const canDict=/^[A-Za-z][A-Za-z' -]*$/.test(dictionaryWord) && dictionaryWord.length<=60 && dictionaryWord.split(/\s+/).length<=6;
    const dictionary=async show=>{
      show.loading('正在查询词典…',dictionaryWord);
      const entry=await send('dictionary',{word:dictionaryWord});
      show(renderDictionaryEntry(entry),entry.word,'词典详解');
    };
    const labels=[];
    if(canDict) labels.push(['词典',dictionary]);
    labels.push(['翻译',quick],[text.split(/\s+/).length<=4?'术语解释':'划句解释',explain],
      [part?'重译本段':'重新翻译',replace],['双语复制',bilingual],['侧栏',()=>send('panel')]);
    const show=openTools(box,labels,{dict:canDict});
    if (glossary) show(glossary,text,'术语库');
  }
  function selectLater(ms) {
    clearTimeout(selectionDelay);
    selectionDelay=setTimeout(selectAction,ms);
  }
  function buildTerms() {
    terms = new Map(Object.entries(config.terms||{}).filter(([x,v])=>x && x.length<=90 && typeof v==='string')
      .map(([x,v])=>[x.toLowerCase(),v]));
    const keys=[...terms.keys()].sort((a,b)=>b.length-a.length).slice(0,3500).map(k=>k.replace(/[.*+?^$()|[\]\\]/g,'\\$&'));
    termPattern=keys.length?new RegExp('(?<![a-z0-9_])(?:'+keys.join('|')+')(?![a-z0-9_])','gi'):null;
  }
  function showTerm(x,y) {
    if (!termPattern || !active || pointerDown || !tools.hidden || !menu.hidden || !getSelection()?.isCollapsed) return;
    const caret=document.caretPositionFromPoint(x,y);
    const n=caret?.offsetNode;
    if (n?.nodeType !== 3 || !n.parentElement || !inEnglish(n.parentElement)) return;
    const start = Math.max(0,caret.offset-95);
    termPattern.lastIndex=0;
    const s=n.data.slice(start,caret.offset+95);
    let m;
    while ((m=termPattern.exec(s))) {
      if (start+m.index>caret.offset || start+termPattern.lastIndex<caret.offset) continue;
      const r=document.createRange(); r.setStart(n,start+m.index); r.setEnd(n,start+termPattern.lastIndex);
      if (![...r.getClientRects()].some(rect=>x>=rect.left && x<=rect.right && y>=rect.top && y<=rect.bottom)) return;
      tip.replaceChildren(element('b','',m[0]),document.createTextNode(terms.get(m[0].toLowerCase())));
      place(tip,r.getBoundingClientRect()); return;
    }
  }
  function canvasDataUrl(source, width, height) {
    const ratio=Math.min(1,3500/Math.max(width,height));
    const c=element('canvas');
    c.width=Math.max(1,Math.round(width*ratio)); c.height=Math.max(1,Math.round(height*ratio));
    const ctx=c.getContext('2d');
    ctx.fillStyle='white'; ctx.fillRect(0,0,c.width,c.height);
    ctx.drawImage(source,0,0,c.width,c.height);
    return c.toDataURL('image/png');
  }
  async function imagePayload(img) {
    const width=img.naturalWidth, height=img.naturalHeight;
    if (width && height) {
      try { return {dataUrl:canvasDataUrl(img,width,height)}; }
      catch { /* cross-origin image: try fetching or pass public URL */ }
    }
    const src=img.currentSrc || img.src;
    if (!/^https?:\/\//i.test(src)) throw new Error('无法在本地读取该图片，请使用可访问的原图');
    try {
      const u=new URL(src);
      if (u.origin===location.origin) {
        const res=await fetch(u.href,{credentials:'same-origin',signal:AbortSignal.timeout(7000)});
        if (res.ok && /^image\//i.test(res.headers.get('Content-Type')) && Number(res.headers.get('Content-Length'))<=12e6) {
          const blob=await res.blob();
          if (blob.size<=12e6) {
            const bmp=await createImageBitmap(blob);
            try { return {dataUrl:canvasDataUrl(bmp,bmp.width,bmp.height)}; }
            finally { bmp.close(); }
          }
        }
      }
    } catch {}
    if (config.localOnly) throw new Error('无法在本地读取该图片，请使用可访问的原图');
    return {src};
  }
  async function readImage(img) {
    if (!active || !img?.isConnected) return;
    const box=imageButton.getBoundingClientRect();
    imageButton.hidden=true;
    let source='',translation='';
    const hasVision=!!(config?.settings?.vision && !config.localOnly && config.settings.providers?.some(p=>p.enabled&&p.vision&&p.type==='openai'));
    const runImage=async(useVision,show,version)=>{
      try {
        show.loading(useVision?'正在调用视觉模型识别…':'正在识别图中文字…');
        const payload=await imagePayload(img);
        const data=await send(useVision?'vision':'ocr',payload);
        source=data.text.trim();
        if (!source) return show('没有识别到可翻译的英文');
        if (!active || toolVersion!==version) return;
        show.loading('正在翻译…',source);
        const opts={text:source,academic:scholarly,priority:0};
        const t=await send('translate',{...opts,phase:'quick'});
        translation=t.text;
        show(translation,source,qualityName(t));
        if (t.refine && active && toolVersion===version) {
          const r=await quietly('translate',{...opts,phase:'refine'});
          if (r?.text) { translation=r.text; show(translation,source,'精翻'); }
        }
      } catch (err) { show(err.message,source || '图片识别未完成'); }
    };
    const ops=[
      ['复制原文',fn=>source?copy(source,fn):fn('识别完成后可以复制')],
      ['双语复制',fn=>translation?copy(source+'\n'+translation,fn):fn('翻译完成后可以复制')]
    ];
    if (hasVision) ops.push(['视觉识别',fn=>runImage(true,fn,toolVersion)]);
    const show=openTools(box,ops);
    await runImage(false,show,toolVersion);
  }
  function pointer(e) {
    if (!active || !e.isTrusted) return;
    clearTimeout(tooltipDelay);
    tip.hidden=true;
    if (e.target===overlay || !tools.hidden || !menu.hidden || pointerDown) return;
    const img=e.target;
    if (img instanceof HTMLImageElement && !img.closest('[contenteditable], [data-lume]')) {
      const r=img.getBoundingClientRect();
      if (r.width>88 && r.height>50 && img.complete) {
        imageTarget=img; imageButton.hidden=false;
        imageButton.style.left=clamp(r.right-109,innerWidth-105)+'px';
        imageButton.style.top=clamp(r.top+7,innerHeight-38)+'px';
        return;
      }
    }
    imageButton.hidden=true;
    if (termPattern) tooltipDelay=setTimeout(()=>showTerm(e.clientX,e.clientY),480);
  }

  // A settings update or a page navigation invalidates stale asynchronous work.
  let lastPolicy='', reevaluate=0, viewportTask=0, refresher=0, closed=false;
  const listeners=new AbortController();
  function watch(target,event,fn,capture=true) {
    target?.addEventListener(event,fn,{capture,passive:true,signal:listeners.signal});
  }
  function stop() {
    active=false; generation++;
    mutations.disconnect(); watching.disconnect();
    for (const id of [pumping,checking,reporting,swept,nextScan,selectionDelay,tooltipDelay,viewportTask]) clearTimeout(id);
    pumping=checking=reporting=swept=nextScan=viewportTask=executing=refining=0;
    for (const b of blocks.values()) b.parts.forEach(removePart);
    blocks.clear(); jobs=[]; dirty.clear(); seenRoots.clear(); tasks.clear(); deferred.clear(); failed.clear(); docTerms.clear();
    imageTarget=null;
    if (imageButton) imageButton.hidden=true;
    closeMenu(); closeTools();
  }
  function shutdown() {
    if (closed) return;
    closed=true; stop();
    listeners.abort(); overlay?.remove();
    clearTimeout(reevaluate); clearTimeout(refresher); clearInterval(recovery);
  }
  function start() {
    active=true; scholarly=isAcademic();
    buildTerms();
    mutations.observe(document.documentElement,{
      childList:true,subtree:true,characterData:true,attributes:true,
      attributeFilter:['hidden','aria-hidden','contenteditable','translate','inert']
    });
    if (document.body) scan(document.body);
  }
  async function refresh() {
    const request=++stateRequest;
    clearTimeout(refresher);
    try {
      const s=await send('state');
      if (closed || request!==stateRequest || !s.settings) return;
      const policy=JSON.stringify([s.enabled,s.mode,s.privateMode,s.localOnly,s.settings.local,s.settings.providers,s.terms]);
      config=s;
      if (lastPolicy!==policy) {
        stop(); lastPolicy=policy;
        if (config.enabled) start();
      } else if (active) {
        scholarly=isAcademic();
        for (const b of blocks.values()) for (const p of b.parts) {
          if (p.host?.isConnected) applyZhStyle(p.host, p.owner, p.text.length, p.owner.matches(control) || p.owner.closest('nav,[role="navigation"],button'));
        }
        retry(true);
      }
      refreshBall();
    } catch {
      if (!closed && request === stateRequest) refresher=setTimeout(refresh,5000);
    }
  }
  function route() {
    if (location.href===lastAddress) return;
    lastAddress=location.href; closeTools(); closeMenu();
    clearTimeout(reevaluate);
    reevaluate=setTimeout(()=>{
      scholarly=isAcademic();
      if (active && document.body) scan(document.body);
      refresh();
    },150);
  }
  function viewChanged(e) {
    if (e?.target===overlay) return;
    if (e?.type==='resize') moveBall();
    if (!active) return;
    if (tip) tip.hidden=true;
    if (imageButton) imageButton.hidden=true;
    if (viewportTask) return;
    viewportTask=setTimeout(()=>{
      viewportTask=0; flushDeferred(); schedule();
    },70);
  }
  watch(window,'pointerdown',e=>{
    if (!e.isTrusted || e.target===overlay) return;
    pointerDown=true; closeTools(); closeMenu();
  });
  watch(window,'pointerup',e=>{
    pointerDown=false;
    if (e.target!==overlay && e.isTrusted && active) selectLater(90);
    flushDeferred();
  });
  watch(window,'pointercancel',()=>{pointerDown=false;gesture=null;});
  watch(window,'pointermove',pointer);
  watch(window,'pointerout',e=>{
    if (deferred.size && !viewportTask) viewportTask=setTimeout(()=>{
      viewportTask=0;flushDeferred();schedule();
    },70);
    if (!e.relatedTarget && tip) { tip.hidden=true; clearTimeout(tooltipDelay); }
  });
  watch(window,'keydown',e=>{
    if (e.key==='Escape') { closeMenu(); closeTools(); }
  });
  watch(window,'keyup',e=>{
    if (active && e.shiftKey && e.key.startsWith('Arrow')) selectLater(230);
  });
  watch(document,'scroll',viewChanged);
  watch(window,'resize',viewChanged);
  watch(document,'visibilitychange',()=>{
    if (active && !document.hidden) { flushDeferred(); retry(); schedule(); route(); }
  });
  watch(window,'online',()=>retry(true));
  watch(window,'pageshow',e=>{ if (e.persisted) refresh(); });
  watch(window,'popstate',route);
  watch(window,'hashchange',route);
  watch(window.navigation,'navigatesuccess',route);
  runtime.onMessage.addListener(msg=>{
    if (closed) return;
    if (msg.type==='changed') refresh();
    if (msg.type==='retryNow') retry(true);
  });
  const recovery=setInterval(()=>{
    if (!runtime.id) { shutdown(); return; }
    if (!document.hidden && active) { route(); retry(); flushDeferred(); }
  },12000);
  refresh();
})();
