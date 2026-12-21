// Native PDF text is arranged by glyph positions, not by item order.
// Split at the gutter only where there is evidence for both columns.
const med = a => a.sort((x,y) => x-y)[a.length >> 1] || 0;
function rowText(items) {
  let str = '', prev;
  for (let idx = 0; idx < items.length; idx++) {
    const i = items[idx];
    if (i.script) {
      let sub = i.s;
      while (idx + 1 < items.length && items[idx + 1].script === i.script) { idx++; sub += items[idx].s; }
      sub = sub.trim();
      if (sub) str += (i.script === 'sub' ? '_' : '^') + (sub.length > 1 ? '{' + sub + '}' : sub);
      prev = items[idx];
      continue;
    }
    if (prev && i.x-prev.end > i.h*.17 && !/^[-.,;:!?)]/.test(i.s)) str += ' ';
    str += i.s;
    prev=i;
  }
  return str.replace(/\s+/g,' ').trim();
}
function line(items) {
  const main=items.filter(i=>!i.script);
  return {text:rowText(items), h:med((main.length?main:items).map(i=>i.h)), x:items[0].x,
    end:items.at(-1).end,y:items[0].y,bold:items.some(i=>i.bold),mono:items.every(i=>i.mono)};
}
function linesToParagraphs(lines, baseline, out) {
  if (!lines.length) return;
  const left=med(lines.map(l=>l.x)), right=med(lines.map(l=>l.end));
  let p,prev;
  for (const l of lines) {
    const {text:s, h, y}=l;
    if (!s) continue;
    const heading = h>baseline*1.14 || (s.length<100 && (l.bold || /^(?:[IVX]+\. |\d+(?:\.\d+)*\.? [A-Z]|[A-Z\s-]{5,}$|Abstract$|Introduction$|Conclusion$|References$|Keywords$)/.test(s)));
    const math = (/[∫∑∏√∂∈∇∥∞≡≠≤≥≈]/u.test(s) || /[=<>∝±]/.test(s)) && !/[a-z]{5,} [a-z]{4,} [a-z]{4,}/.test(s);
    const code = l.mono || /^(?:#include\s|(?:async\s+)?(?:def|class|function|import|const|let|var|return|public|private|void|struct)\s+[\w.]+[^\n]*[;{:=(]|(?:for|if|while)\s*\(|[{}];?$)|^[\w.]+\([^)]*\);$/.test(s);
    const breakBefore = !prev || h<baseline*.8 || code || prev.code || math || prev.math || prev.heading!==heading ||
      (heading && Math.abs(prev.h-h)>1) || y-prev.y>Math.max(prev.h,h)*1.68 ||
      (l.x>left+baseline*.7 && l.x-prev.x>baseline*.7 && /[.!?]["”')\]]?$/.test(prev.text)) ||
      (prev.end<right-2*baseline && /[.!?]["”')\]]?$/.test(prev.text)) ||
      /^(?:Fig(?:ure)?\.?\s+\d|Table\s+[IVX0-9]|[•●▪]|\[\d+\])/.test(s) || p.text.length>1400;
    if (breakBefore) {
      p={text:s,heading,math,code,firstIndent:Math.max(0,l.x-left),endGap:Math.max(0,right-l.end),h:Math.max(baseline,h)}; out.push(p);
    } else {
      if (/[a-z]-$/.test(p.text) && /^[a-z]/.test(s)) p.text=p.text.slice(0,-1)+s;
      else p.text+=' '+s;
      p.endGap=Math.max(0,right-l.end);
    }
    prev={...l,math,heading,code};
  }
}
export function canJoinParagraphs(a, b) {
  if (!a || !b || a.heading || a.math || a.code || b.heading || b.math || b.code) return false;
  const at = a.text.trim(), bt = b.text.trim();
  if (at.length < 20 || at.length + bt.length > 1800) return false;
  if (/[.!?。！？:：;；]["”')\]}]?$/.test(at)) return false;
  const h = a.h || 10;
  if ((a.endGap ?? 0) > h * 2.6 || (b.firstIndent ?? 0) > h * 0.75) return false;
  if (/^(?:Fig(?:ure)?\.?\s+\d|Table\s+[IVX0-9]|Algorithm\s+\d|[•●▪]|\[\d+\])/.test(bt)) return false;
  return /[a-z]-$/.test(at) || /^[a-z(]/.test(bt) ||
    /(?:,|—|–|\b(?:the|a|an|of|in|to|for|with|on|at|by|from|and|or|as|that|which|whose|into|over|under|between|through|during|without|within|via|using|are|is|was|were|be|been|can|may|will|should|must|have|has|had))\s*$/i.test(at);
}
export function joinParagraphText(aText, bText) {
  const at = aText.trimEnd(), bt = bText.trimStart();
  return /[a-z]-$/.test(at) && /^[a-z]/.test(bt) ? at.slice(0, -1) + bt : at + ' ' + bt;
}
export function reflow(content,vp) {
  const tokens=[];
  let rotated=0;
  for (const it of content.items) {
    if(!it.str?.trim()) continue;
    const {transform:[a,b,c,d,x,y]}=it;
    const [xx,yy]=vp.convertToViewportPoint(x,y);
    const h=it.height || Math.hypot(c,d) || 10;
    if(Math.abs(b)>Math.abs(a)) rotated++;
    const font=content.styles[it.fontName]?.fontFamily || '';
    tokens.push({s:it.str.normalize('NFKC').replace(/\u00ad/g,''),h,x:xx,end:xx+it.width,y:yy,bold:/bold/i.test(font),mono:/mono|courier|consolas/i.test(font)});
  }
  if(!tokens.length) return {items:[],complex:true,dual:false};
  const H=med(tokens.map(t=>t.h)), rows=[];
  for (const t of tokens.sort((a,b)=>a.y-b.y||a.x-b.x)) {
    const last=rows.at(-1);
    if(last && Math.abs(t.y-last.y)<H*.38) last.parts.push(t);
    else rows.push({y:t.y,parts:[t]});
  }
  for (let ri=0; ri<rows.length; ri++) {
    const r=rows[ri];
    if (r.y<vp.height*.085 || r.y>vp.height*.915) continue;
    if (!r.parts.every(t=>t.h<H*.85) || rowText(r.parts).length>16) continue;
    const x0=Math.min(...r.parts.map(t=>t.x));
    for (const adj of [rows[ri-1], rows[ri+1]]) {
      if (!adj || adj.merged || Math.abs(adj.y-r.y)>=H*.72) continue;
      const script=r.y>adj.y+H*.14?'sub':r.y<adj.y-H*.14?'sup':'';
      if (!script) continue;
      const host=adj.parts.find(t=>!t.script && t.h>=H*.85 && x0>=t.end-H*.2 && x0<=t.end+H*.6);
      if (host) {
        for (const t of r.parts) t.script=script;
        adj.parts.push(...r.parts);
        r.merged=true;
        break;
      }
    }
  }
  const cleanRows=rows.filter(r=>!r.merged && !((r.y<vp.height*.085||r.y>vp.height*.915)&&/^(?:Page\s+)?\d{1,4}(?:\s*(?:\/|of)\s*\d{1,4})?$/i.test(rowText(r.parts))));
  const width=vp.width;
  const gutter=width/2;
  let separated=0,both=0,tabular=0,crossing=0;
  for (const r of cleanRows) {
    const parts=r.parts.sort((a,b)=>a.x-b.x);
    const spaces=parts.slice(1).map((p,i)=>p.x-parts[i].end);
    if(spaces.filter(w=>w>H).length>=2) tabular++;
    const cross=parts.find(p=>p.x<gutter && p.end>gutter);
    r.left=parts.filter(p=>p.x<gutter);
    r.right=parts.filter(p=>p.x>=gutter);
    if(r.left.length && r.right.length) {
      both++;
      if(r.right[0].x-r.left.at(-1).end>=H*.8) separated++;
      else r.span=true;
    }
    if (cross) r.span=true;
    if (r.span) crossing++;
  }
  const dual = (separated>=3 && separated>=both*.55 && separated>=crossing*.35) ||
    (separated>=2 && cleanRows.length<=5 && crossing<=1) ||
    (cleanRows.length>=9 && crossing<cleanRows.length*.18 && cleanRows.filter(r=>r.right.length && !r.span).length>=cleanRows.length*.28 && cleanRows.filter(r=>r.left.length).length>=cleanRows.length*.28);
  let left=[],right=[],full=[];
  const items=[];
  const flush = () => {
    const fullItems=[], leftItems=[], rightItems=[];
    linesToParagraphs(full,H,fullItems);
    linesToParagraphs(left,H,leftItems);
    linesToParagraphs(right,H,rightItems);
    if(leftItems.length && rightItems.length && canJoinParagraphs(leftItems.at(-1), rightItems[0])){
      const head=rightItems.shift(), tail=leftItems.at(-1);
      tail.text=joinParagraphText(tail.text, head.text);
      tail.endGap=head.endGap;
    }
    items.push(...fullItems, ...leftItems, ...rightItems);
    full=[];left=[];right=[];
  };
  for (const r of cleanRows) {
    if(!dual || r.span) {
      if(left.length || right.length)flush();
      full.push(line(r.parts));
    } else {
      if(full.length)flush();
      if(r.left.length)left.push(line(r.left));
      if(r.right.length)right.push(line(r.right));
    }
  }
  flush();
  const text=items.map(p=>p.text).join(' ');
  const corrupt=(text.match(/[\u0000-\u0008\ufffd\ue000-\uf8ff]/g)||[]).length;
  const complex = text.length<48 || corrupt>text.length*.015 || rotated>tokens.length*.15 ||
    tabular>Math.max(1,cleanRows.length*.08) || (dual && crossing>cleanRows.length*.25) ||
    (cleanRows.length>8 && items.length>cleanRows.length*.78 && items.some(p=>p.text.length<8));
  return {items,dual,complex};
}
export function fromOCR(text) {
  return text.trim().split(/\n\s*\n/).flatMap(p=>p.replace(/([a-z])-\n([a-z])/g,'$1$2')
    .replace(/\s+/g,' ').trim().match(/.{1,1400}(?:\s|$)|\S{1400}/g) || []).map(text=>({text:text.trim()})).filter(p=>p.text);
}
