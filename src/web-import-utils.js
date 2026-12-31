'use strict';
const cheerio = require('cheerio');

function extractStrict(html, pageUrl) {
  const $ = cheerio.load(html, { decodeEntities: true });
  const pageTitle = $('meta[property="og:title"]').attr('content') || $('title').first().text() || new URL(pageUrl).hostname;
  const linkSelector = 'a,button,[role="link"],[role="button"]';

  // The chapter body must be bounded by two repeated navigation groups:
  // "Chương trước | Mục lục | Chương sau". We intentionally do not fall
  // back to guessing the whole article/main/body when those boundaries are absent.
  function normalizeNavLabel(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd').replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function classifyNavLink(element) {
    const node = $(element);
    const label = normalizeNavLabel([
      node.text(),
      node.attr('aria-label'),
      node.attr('title'),
      node.attr('data-title')
    ].filter(Boolean).join(' '));
    if (!label) return null;
    if (/(^|\b)(muc luc|danh sach chuong|table of contents|contents|chapter list|toc)(\b|$)/.test(label)) return 'toc';
    if (/(^|\b)(chuong\s*)?(truoc|truoc do|previous|prev)(\b|$)/.test(label)) return 'previous';
    if (/(^|\b)(chuong\s*)?(sau|tiep|tiep theo|ke tiep|next)(\b|$)/.test(label)) return 'next';
    return null;
  }

  function isWithin(node, ancestor) {
    for (let current = node; current; current = current.parent) {
      if (current === ancestor) return true;
    }
    return false;
  }

  function commonElementAncestor(nodes) {
    for (let current = nodes[0]?.parent; current; current = current.parent) {
      if (current.type !== 'tag') continue;
      if (nodes.every(node => isWithin(node, current))) return current;
    }
    return null;
  }

  // Keep document order for each DOM node so we can cut everything before
  // the first navigation group and after the second one without parsing the
  // page as plain text (which could accidentally match sidebar/menu content).
  const positions = new Map();
  let domIndex = 0;
  function indexDom(node) {
    const first = domIndex++;
    for (const child of node.children || []) indexDom(child);
    positions.set(node, { first, last: domIndex - 1 });
  }
  const root = $.root()[0];
  indexDom(root);

  const roleLinks = { previous: [], toc: [], next: [] };
  $(linkSelector).each((_index, element) => {
    const role = classifyNavLink(element);
    if (role && roleLinks[role].length < 20) roleLinks[role].push(element);
  });

  const candidateMap = new Map();
  for (const previous of roleLinks.previous) {
    for (const toc of roleLinks.toc) {
      for (const next of roleLinks.next) {
        const selected = [previous, toc, next];
        const candidate = commonElementAncestor(selected);
        if (!candidate || ['html', 'body'].includes(String(candidate.name || '').toLowerCase())) continue;
        const candidatePos = positions.get(candidate);
        const selectedPositions = selected.map(node => positions.get(node)?.first).filter(Number.isInteger);
        if (!candidatePos || selectedPositions.length !== 3) continue;
        const selectedSpan = Math.max(...selectedPositions) - Math.min(...selectedPositions);
        if (selectedSpan > 100) continue;

        const controls = $(candidate).find(linkSelector).toArray();
        if (controls.length < 3 || controls.length > 12) continue;
        const candidateRoles = controls.map(classifyNavLink).filter(Boolean);
        if (!candidateRoles.includes('previous') || !candidateRoles.includes('toc') || !candidateRoles.includes('next')) continue;

        const textLength = $(candidate).text().replace(/\s+/g, ' ').trim().length;
        const nodeSpan = candidatePos.last - candidatePos.first;
        // A navigation group is small. These bounds prevent a page-wide wrapper
        // (or a wrapper containing the story itself) from being treated as a marker.
        if (textLength > 900 || nodeSpan > 180) continue;

        const ordered = selected.slice().sort((a, b) => positions.get(a).first - positions.get(b).first);
        if (ordered[0] !== previous || ordered[1] !== toc || ordered[2] !== next) continue;

        const metric = nodeSpan + textLength * 0.2 + controls.length * 2;
        const key = `${candidatePos.first}:${candidatePos.last}`;
        const current = candidateMap.get(key);
        if (!current || metric < current.metric) {
          candidateMap.set(key, { node: candidate, first: candidatePos.first, last: candidatePos.last, metric, textLength, nodeSpan });
        }
      }
    }
  }

  // Collapse nested matches, retaining the smallest DOM element for each group.
  const rawGroups = [...candidateMap.values()].sort((a, b) => a.metric - b.metric);
  const groups = [];
  for (const candidate of rawGroups) {
    if (groups.some(group => group.node === candidate.node || isWithin(candidate.node, group.node) || isWithin(group.node, candidate.node))) continue;
    groups.push(candidate);
  }
  groups.sort((a, b) => a.first - b.first);

  if (groups.length < 2) {
    throw new Error('Không tìm thấy đủ hai cụm điều hướng “Chương trước – Mục lục – Chương sau” ở đầu và cuối chương. App không lấy toàn trang để tránh lẫn nội dung bên ngoài.');
  }

  function collectRangeText(node, from, to, chunks) {
    const position = positions.get(node);
    if (!position || position.last < from || position.first > to) return;
    if (node.type === 'text') {
      if (position.first >= from && position.first <= to) chunks.push(node.data || '');
      return;
    }
    const tag = String(node.name || '').toLowerCase();
    if (['script', 'style', 'noscript', 'svg', 'template'].includes(tag)) return;
    for (const child of node.children || []) collectRangeText(child, from, to, chunks);
  }

  function countParagraphsInRange(node, from, to) {
    const position = positions.get(node);
    if (!position || position.last < from || position.first > to) return 0;
    let count = node.type === 'tag' && String(node.name || '').toLowerCase() === 'p' ? 1 : 0;
    for (const child of node.children || []) count += countParagraphsInRange(child, from, to);
    return count;
  }

  // If the page has extra navigation groups (for example in a header/sidebar),
  // select the adjacent pair that encloses the most paragraph-rich chapter text.
  const intervals = [];
  for (let i = 0; i < groups.length - 1; i++) {
    const from = groups[i].last + 1;
    const to = groups[i + 1].first - 1;
    if (from > to) continue;
    const chunks = [];
    collectRangeText(root, from, to, chunks);
    const rawText = chunks.join(' ').replace(/\s+/g, ' ').trim();
    if (rawText.length < 80 || rawText.length > 2_000_000) continue;
    const paragraphs = countParagraphsInRange(root, from, to);
    const score = Math.log(rawText.length + 1) * 20 + Math.min(paragraphs, 150) * 8;
    intervals.push({ from, to, rawLength: rawText.length, paragraphs, score });
  }

  intervals.sort((a, b) => b.score - a.score);
  const selectedInterval = intervals[0];
  if (!selectedInterval) {
    throw new Error('Đã thấy cụm điều hướng nhưng không tìm được phần văn bản đủ dài nằm giữa hai cụm. App không lấy toàn trang.');
  }

  // Physically prune all DOM nodes outside the selected interval. Ancestor
  // wrappers are retained only when they contain part of the chapter range.
  function pruneOutsideRange(node) {
    for (const child of [...(node.children || [])]) {
      const position = positions.get(child);
      if (!position || position.last < selectedInterval.from || position.first > selectedInterval.to) {
        $(child).remove();
      } else {
        pruneOutsideRange(child);
      }
    }
  }
  pruneOutsideRange(root);

  // Strip remaining page chrome that happens to sit between the two markers.
  $('script,style,noscript,svg,iframe,header,footer,nav,aside,form,button,input,select,textarea,canvas,video,audio,source,figure,figcaption,template,[hidden],[aria-hidden="true"]').remove();
  const noisePattern = /(sidebar|side-bar|widget|comment|reply|related|recommend|suggest|advert|(^|[-_\s])ads?($|[-_\s])|banner|toolbar|breadcrumb|pagination|social|share|menu|navbar|navigation|author-box|rating|catalog|ranking|chapter-list|list-chapter)/i;
  $('[id], [class]').each((_index, element) => {
    const marker = `${$(element).attr('id') || ''} ${$(element).attr('class') || ''}`;
    if (noisePattern.test(marker)) $(element).remove();
  });

  // Chapter headings are metadata, not part of the spoken chapter body.
  $('h1,h2,h3,.chapter-title,.title-chapter,.book-title,.story-title,.entry-title').remove();

  const body = $('body').length ? $('body') : $.root();
  let textHtml = body.html() || '';
  textHtml = textHtml
    .replace(/<(br|hr)\b[^>]*>/gi, '\n')
    .replace(/<\/(p|div|section|article|blockquote|li|h[1-6])\s*>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ');
  const decoded = cheerio.load(`<div>${textHtml}</div>`).text();
  const normalized = decoded
    .replace(/\u00a0/g, ' ')
    .replace(/[\t\r ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .join('\n\n')
    .trim();

  if (normalized.length < 80) throw new Error('Nội dung nằm giữa hai cụm điều hướng quá ngắn; app đã từ chối lấy thêm nội dung bên ngoài.');
  return { title: String(pageTitle).replace(/\s+/g, ' ').trim().slice(0, 160), content: normalized };
}

const SELECTORS = [
  '#chapter-c', '#chapter-content', '#chapterContent', '#chapter_content',
  '#content-chapter', '#read-content', '#reading-content', '#truyen-content',
  '#novel-content', '.chapter-content', '.chapter_content', '.chapter-c',
  '.chapter-body', '.chapter-text', '.content-chapter', '.reading-content',
  '.read-content', '.truyen-content', '.novel-content', '[itemprop="articleBody"]'
];
const NOISE = /(?:^|[\s_-])(?:ads?|advert(?:isement|ising)?|banner|sidebar|widget|comments?|reply|related|recommend(?:ed|ation)?|social|share|breadcrumb|pagination|toolbar|navbar|navigation|chapter-nav|chapter-list|list-chapter|rating|menu|footer)(?:$|[\s_-])/i;
const BLOCKS = new Set(['p','div','section','article','blockquote','li','h1','h2','h3','h4','h5','h6','pre']);
function normalizeText(value) {
  return String(value || '').replace(/\u00a0/g,' ').replace(/[\u200b\ufeff]/g,'')
    .replace(/[ \t\r\f]+/g,' ').replace(/ *\n */g,'\n')
    .split('\n').map(line => line.trim()).filter(Boolean).join('\n\n').trim();
}
function isHidden($, element) {
  for (let node = element; node && node.name; node = node.parent) {
    const el = $(node);
    if (el.attr('hidden') !== undefined || el.attr('aria-hidden') === 'true' ||
        /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(el.attr('style') || '')) return true;
  }
  return false;
}
function cleanRegion($, element) {
  // Work on a copy; other candidates remain unaffected.
  const region = $(element).clone();
  region.find('script,style,noscript,svg,iframe,header,footer,nav,aside,form,button,input,select,textarea,canvas,video,audio,source,figure,figcaption,template,[hidden],[aria-hidden="true"],h1,h2,h3,.chapter-title,.title-chapter,.book-title,.story-title').remove();
  region.find('[id],[class],[style]').each((_, node) => {
    const marker = ($(node).attr('id') || '') + ' ' + ($(node).attr('class') || '');
    if (NOISE.test(marker) || /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test($(node).attr('style') || '')) $(node).remove();
  });
  const chunks = [];
  // Iterate rather than recurse; preserve inline text and block/BR boundaries.
  const stack = [{ node: region[0], exit: false }];
  while (stack.length) {
    const { node, exit } = stack.pop();
    if (!node) continue;
    if (node.type === 'text') { chunks.push(node.data || ''); continue; }
    const tag = String(node.name || '').toLowerCase();
    if (exit) { if (BLOCKS.has(tag)) chunks.push('\n'); continue; }
    if (tag === 'br' || tag === 'hr') { chunks.push('\n'); continue; }
    if (BLOCKS.has(tag)) chunks.push('\n');
    stack.push({ node, exit: true });
    for (let i = (node.children || []).length - 1; i >= 0; i--) stack.push({ node: node.children[i], exit: false });
  }
  const content = normalizeText(chunks.join(''));
  const linkLength = region.find('a').toArray().reduce((sum, n) => sum + $(n).text().trim().length, 0);
  return { content, linkRatio: linkLength / Math.max(content.length, 1), paragraphs: content.split('\n\n').length };
}
function goodRegion(result, weak = false) {
  return result.content.length >= 80 && result.content.length <= 2_000_000 &&
    result.linkRatio < (weak ? 0.15 : 0.35) &&
    (!weak || result.paragraphs >= 3 && result.content.length >= 250);
}
function titleFor($, url) {
  return String($('.chapter-title,.title-chapter').first().text().trim() || $('meta[property="og:title"]').attr('content') || $('h1').first().text().trim() || $('title').first().text() || new URL(url).hostname)
    .replace(/\s+/g,' ').trim().slice(0,160);
}
function isBlocked($) {
  const title = $('title').text().trim();
  return /^(just a moment|attention required|access denied|verify (that )?you are human|checking your browser|captcha|403 forbidden|429 too many requests)(?:\b|[.!…])/i.test(title)
    || $('#challenge-form,#cf-challenge-running,#cf-challenge-stage').length > 0;
}
function sourceProfile(rawUrl) {
  const url = new URL(rawUrl);
  const host = url.hostname.toLowerCase().replace(/^www\./,'');
  const path = url.pathname.replace(/\/+$/,'');
  if (host === 'dichtienghoa.net') return {
    name: 'Dịch Tiếng Hoa', id: 'dth',
    isListing: !path || /^\/truyen\/\d+$/.test(path)
  };
  if (['sangtacviet.com','sangtacviet.app'].includes(host)) return {
    name: 'Sáng Tác Việt', id: 'stv',
    isListing: !path || /^\/truyen\/[^/]+\/\d+\/\d+$/.test(path)
  };
  return { name: host, id: 'generic', isListing: false };
}
function cleanDthResult(result, $) {
  const heading = $('h1').first().text().replace(/\s+/g,' ').trim();
  const content = result.content.split('\n\n')
    .filter(line => !/^(?:cập nhật lại nội dung|(?:⬅\s*)?(?:chương trước|trước)|mục lục|(?:chương sau|sau)(?:\s*➡)?)$/iu.test(line.trim()))
    .join('\n\n').trim();
  if (content.length < 80) throw new Error('Không tìm thấy đủ nội dung chương trên Dịch Tiếng Hoa.');
  return { ...result, title: /^chương\s+\d+/iu.test(heading) ? heading.slice(0,160) : result.title, content };
}
function extractWebsiteChapter(html, pageUrl, options = {}) {
  const $ = cheerio.load(html);
  if (isBlocked($)) throw new Error('Website yêu cầu xác minh hoặc chặn truy cập tự động. Hãy sử dụng nội dung bạn có quyền truy cập bằng cách dán văn bản.');
  const profile = sourceProfile(pageUrl);
  if (profile.isListing) throw new Error('Đây là trang chủ hoặc trang thông tin truyện của ' + profile.name + '. Hãy mở một chương và sao chép đường dẫn chương.');
  if (profile.id === 'dth') {
    // Remove the observed refresh control before extracting, so it cannot
    // be joined to the first paragraph when markup has no intervening newline.
    $('a,button,[role="button"],span').each((_, node) => {
      if ($(node).text().replace(/\s+/g,' ').trim().toLocaleLowerCase('vi') === 'cập nhật lại nội dung') $(node).remove();
    });
    html = $.html();
  }
  const mode = options.mode || 'auto';
  if (!['auto','strict','selector'].includes(mode)) throw new Error('Chế độ nhập website không hợp lệ.');
  const finish = result => {
    const out=profile.id==='dth'?cleanDthResult(result,$):result;
    const paragraphs=out.content.split('\n\n');
    const title=out.title.trim().normalize('NFC');
    if(/^(chương|hồi|tập|quyển|phần)\s+\d/iu.test(title) && paragraphs[0].trim().normalize('NFC')===title &&
       paragraphs.slice(1).join('\n\n').length>=80)out.content=paragraphs.slice(1).join('\n\n');
    if(/(?:nhấp|bấm|click) (?:vào )?(?:đây )?để tải (?:nội dung |lại )?chương|đang tải (?:nội dung|chương)\s*[.…]|tải chương (?:thất bại|không thành công)|đăng nhập để (?:xem|đọc|mở) (?:tiếp|chương)|vui lòng mở khóa chương|chương này (?:đã bị khóa|yêu cầu trả phí)/iu.test(out.content))throw Error('Trang chưa hiện nội dung chương. Hãy kiểm tra tại cửa sổ nguồn.');
    if(profile.id==='stv' && out.content.length<500 && /đọc trên web để có chất lượng|nội dung chưa được tải/iu.test(out.content))throw Error('Sáng Tác Việt chưa tải chương.');
    return out;
  };
  if (mode === 'strict') return finish({ ...extractStrict(html,pageUrl), method: 'strict', methodLabel: 'Hai cụm điều hướng' });
  if (mode === 'auto' && profile.id === 'dth') {
    try { return finish({ ...extractStrict(html,pageUrl), method: 'strict', methodLabel: 'Dịch Tiếng Hoa · hai cụm điều hướng' }); }
    catch { /* Fall back only to a recognized chapter container. */ }
  }
  const title = titleFor($,pageUrl);
  if (mode === 'selector') {
    const selector = String(options.selector || '').trim();
    if (!selector || selector.length > 180) throw new Error('Nhập CSS selector vùng nội dung, ví dụ #chapter-content.');
    let nodes;
    try { nodes = $(selector).toArray(); } catch { throw new Error('CSS selector không hợp lệ.'); }
    if (nodes.length !== 1 || ['html','body','head','main'].includes(String(nodes[0]?.name || '').toLowerCase()) || !nodes[0]?.name) {
      throw new Error('Selector phải chọn đúng một vùng chương cụ thể, không chọn toàn bộ trang.');
    }
    if (isHidden($, nodes[0])) throw new Error('Vùng được chọn đang bị ẩn.');
    const result = cleanRegion($,nodes[0]);
    if (!goodRegion(result)) throw new Error('Vùng được chọn quá ngắn, quá lớn hoặc chứa quá nhiều liên kết.');
    return finish({ title, content: result.content, method: 'selector', methodLabel: 'CSS selector: ' + selector });
  }
  const candidates = new Map();
  const host=new URL(pageUrl).hostname.replace(/^www\./,'');
  const extra=profile.id==='stv'?['#maincontent','#content-container']:host==='vi.wikisource.org'?['.prose']:
    host==='truyenhh3d.com'?['article.art']:['truclamtruyen.com','me.truclamtruyen.com'].includes(host)?['#noi-dung-chuong']:[];
  const selectors=[...extra,...SELECTORS];
  for (const selector of selectors) {
    const matches = $(selector).toArray();
    if (matches.length > 12) continue;
    for (const node of matches) {
      if (candidates.has(node) || isHidden($,node)) continue;
      const result = cleanRegion($,node);
      if (goodRegion(result, selector === '[itemprop="articleBody"]')) candidates.set(node,{ ...result, selector, node });
    }
  }
  const ranked = [...candidates.values()].sort((a,b) => b.content.length - a.content.length);
  // A duplicate wrapper may contain the exact same chapter; reject distinct
  // plausible chapter regions instead of concatenating them or guessing.
  // Prefer the exact nested body over a wrapper that renders a second copy for mobile.
  let best = ranked[0];
  for(const item of ranked){
    if(item===best)continue;
    if(best.content===item.content+'\n\n'+item.content && $(best.node).find(item.node).length)best=item;
  }
  if(profile.id==='stv'){
    const primary=ranked.find(r=>r.selector==='#maincontent');
    if(primary)best=primary;
    else if($('#maincontent').length)throw Error('Sáng Tác Việt chưa tải nội dung chương.');
  }
  if (best) {
    const alternatives = ranked.filter(x => x !== best && x.content !== best.content && !x.content.includes(best.content) && !best.content.includes(x.content) && x.content.length >= best.content.length * 0.55);
    if (!alternatives.length) {
      return finish({ title, content: best.content, method: 'auto', methodLabel: (profile.id === 'generic' ? '' : profile.name + ' · ') + 'Vùng nội dung: ' + best.selector });
    }
  }
  try { return finish({ ...extractStrict(html,pageUrl), method: 'strict', methodLabel: 'Hai cụm điều hướng' }); }
  catch {
    throw new Error(best ? 'Có nhiều vùng nội dung khác nhau. Hãy chọn CSS selector của chương hoặc dán văn bản.' :
      'Không nhận diện được vùng chương. Hãy thử CSS selector (ví dụ #chapter-content) hoặc dán văn bản. App không lấy toàn trang.');
  }
}
module.exports = { isBlocked, extractWebsiteChapter, extractStrict, normalizeText, sourceProfile };
