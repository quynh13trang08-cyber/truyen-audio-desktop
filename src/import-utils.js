'use strict';

(function attachImportUtils(root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ImportUtils = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function createImportUtils() {
  const HEADING_RE = /^\s*(?:#{1,6}\s*)?((?:chương|chapter|hồi|phần|quyển|tập)\s+[^\n]{1,100})\s*$/iu;
  const NUMBER_RE = /(?:chương|chapter|hồi|phần|quyển|tập)\s*(?:số\s*)?(\d+(?:[.,]\d+)?)/iu;

  function normalizeText(value) {
    return String(value ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  }

  function normalizeTitle(value) {
    return String(value ?? '')
      .normalize('NFC')
      .toLocaleLowerCase('vi')
      .replace(/^#+\s*/, '')
      .replace(/[\s:：.\-–—]+$/u, '')
      .replace(/\s+/gu, ' ')
      .trim();
  }

  function normalizeBody(value) {
    return normalizeText(value)
      .split('\n')
      .slice(1)
      .join('\n')
      .replace(/\s+/gu, ' ')
      .trim()
      .normalize('NFC')
      .toLocaleLowerCase('vi');
  }

  function chapterNumber(title) {
    const match = String(title ?? '').match(NUMBER_RE);
    if (!match) return null;
    const value = Number(match[1].replace(',', '.'));
    return Number.isFinite(value) ? value : null;
  }

  function parseChapterSections(value) {
    const text = normalizeText(value);
    const headings = [];
    let offset = 0;
    for (const line of text.split('\n')) {
      const match = line.match(HEADING_RE);
      if (match) headings.push({ start: offset, title: match[1].trim() });
      offset += line.length + 1;
    }
    if (!headings.length) return { text, prefix: text.trim(), blocks: [], hasHeadings: false };

    const prefix = text.slice(0, headings[0].start).replace(/[\n\s]+$/u, '');
    const blocks = headings.map((heading, index) => {
      const end = headings[index + 1]?.start ?? text.length;
      const blockText = text.slice(heading.start, end).trim();
      return {
        title: heading.title,
        key: normalizeTitle(heading.title),
        order: chapterNumber(heading.title),
        text: blockText
      };
    }).filter(block => block.text);
    return { text, prefix, blocks, hasHeadings: blocks.length > 0 };
  }

  function appendChapters(existingValue, incomingValue, options = {}) {
    const existingText = normalizeText(existingValue).trim();
    const incomingText = normalizeText(incomingValue).trim();
    const mode = options.duplicateMode === 'replace' ? 'replace' : 'skip';
    const fallbackTitle = String(options.fallbackTitle || 'Nội dung bổ sung').trim();
    if (!incomingText) throw new Error('File TXT không có nội dung để bổ sung.');
    if (!existingText) throw new Error('Truyện đích hiện không có nội dung.');

    const current = parseChapterSections(existingText);
    const imported = parseChapterSections(incomingText);
    const prefix = current.hasHeadings ? current.prefix : current.text;
    let blocks = current.hasHeadings ? current.blocks.slice() : [];
    let addedCount = 0;
    let replacedCount = 0;
    let exactDuplicateCount = 0;
    let skippedConflictCount = 0;
    const warnings = [];

    const incomingBlocks = imported.hasHeadings
      ? imported.blocks.map((block, index) => {
          if (index !== 0 || !imported.prefix) return block;
          const lines = block.text.split('\n');
          return { ...block, text: [lines[0], imported.prefix, lines.slice(1).join('\n')].filter(Boolean).join('\n') };
        })
      : [{ title: fallbackTitle, key: null, order: null, text: incomingText, unheaded: true }];

    if (!imported.hasHeadings) {
      warnings.push('Không nhận diện được tiêu đề chương trong file. Nội dung sẽ được nối nguyên khối; app không thể tự kiểm tra chương trùng.');
    }
    if (!current.hasHeadings) {
      warnings.push('Truyện đích chưa có tiêu đề chương nhận diện được; nội dung cũ được giữ nguyên ở đầu và không thể đối chiếu trùng với các chương cũ.');
    }

    const structural=/^(quyển|tập|phần)\s/iu;
    const together=[...blocks,...incomingBlocks];
    const volumeMode=together.some(b=>structural.test(b.title)) &&
      together.some(b=>/^(chương|chapter|hồi)\s/iu.test(b.title));
    const groups=[{header:null,rows:[]}];
    let group=groups[0];
    for(const b of blocks){
      if(volumeMode && structural.test(b.title)){
        group={header:b,rows:[]};groups.push(group);
      }else group.rows.push(b);
    }
    const changes=[];
    const describe=(action,title)=>{if(changes.length<12)changes.push(action+' · '+title);};
    const append=(incoming,list)=>{
      const matches=incoming.key?list.filter(existing=>existing.key===incoming.key):[];
      if(!matches.length){
        list.push(incoming);addedCount++;describe('Thêm',incoming.title);
      }else if(matches.some(b=>normalizeBody(b.text)===normalizeBody(incoming.text))){
        exactDuplicateCount++;
      }else if(matches.length===1 && mode==='replace'){
        list[list.indexOf(matches[0])]=incoming;
        replacedCount++;describe('Thay',incoming.title);
      }else{
        skippedConflictCount++;
        if(matches.length>1)warnings.push('Nhiều chương trùng tên, giữ nguyên '+incoming.title+'.');
      }
    };
    if(groups.length>1 && !structural.test(incomingBlocks[0]?.title||''))
      warnings.push('Tệp không ghi quyển ở đầu. Các chương đầu sẽ vào '+group.header.title+'.');
    for(const incoming of incomingBlocks){
      if(volumeMode && structural.test(incoming.title)){
        const matches=groups.filter(g=>g.header?.key===incoming.key);
        if(matches.length>1)throw Error('Có nhiều phần cùng tên '+incoming.title+'. Hãy phân biệt tên từng phần trước khi nhập.');
        group=matches[0];
        if(!group){
          group={header:incoming,rows:[]};groups.push(group);
          addedCount++;describe('Thêm',incoming.title);
        }else if(normalizeBody(incoming.text) && normalizeBody(group.header.text)!==normalizeBody(incoming.text)){
          if(mode==='replace'){group.header=incoming;replacedCount++;describe('Thay',incoming.title);}
          else skippedConflictCount++;
        }else exactDuplicateCount++;
      }else append(incoming,group.rows);
    }
    let allNumbered=false;
    blocks=[];
    for(const part of groups){
      if(part.header)blocks.push(part.header);
      const rows=part.rows;
      const sameKind=new Set(rows.map(b=>/^(\S+)/u.exec(b.key||'')?.[1])).size===1;
      if(rows.length>1 && sameKind && rows.every(b=>Number.isFinite(b.order)) &&
          new Set(rows.map(b=>b.order)).size===rows.length){
        rows.sort((a,b)=>a.order-b.order);
        allNumbered=true;
      }else if(rows.length>1 && rows.some(b=>Number.isFinite(b.order))){
        warnings.push('Giữ thứ tự gốc trong '+(part.header?.title||'phần này')+' vì số chương không rõ hoặc bị trùng.');
      }
      blocks.push(...rows);
    }

    const rebuilt = [];
    if (prefix) rebuilt.push(prefix);
    blocks.forEach(block => rebuilt.push(block.text.trim()));
    const content = rebuilt.filter(Boolean).join('\n\n');

    return {
      content,
      incomingCount: incomingBlocks.length,
      addedCount,
      replacedCount,
      exactDuplicateCount,
      skippedConflictCount,
      duplicateCount: exactDuplicateCount + skippedConflictCount,
      warnings,changes,
      sortedByChapterNumber: allNumbered
    };
  }

  const DEFAULT_PART_MIN_WORDS = 50_000;
  const DEFAULT_PART_MAX_WORDS = 60_000;
  const DEFAULT_PART_TARGET_WORDS = 55_000;

  function countWords(value) {
    // Count without retaining a separate string for every word in a long book.
    const text=String(value ?? '');
    const words=/\S+/gu;
    let count=0;
    while (words.test(text)) count++;
    return count;
  }

  function choosePartCount(totalWords, minWords, maxWords, targetWords) {
    if (totalWords <= maxWords) return 1;
    const minParts = Math.ceil(totalWords / maxWords);
    const maxParts = Math.floor(totalWords / minWords);
    if (minParts <= maxParts) {
      return Math.max(minParts, Math.min(maxParts, Math.round(totalWords / targetWords)));
    }
    // When no part count can keep every part inside both bounds, compare the
    // total number of words outside the allowed range for the two nearest plans.
    // This avoids splitting a 70k–80k TXT into two unnecessarily small parts.
    const previousCount = Math.max(1, minParts - 1);
    const oversizedDeviation = Math.max(0, totalWords - maxWords * previousCount);
    const undersizedDeviation = Math.max(0, minWords * minParts - totalWords);
    return undersizedDeviation < oversizedDeviation ? minParts : previousCount;
  }

  function estimatePartCount(totalWords, options = {}) {
    const minWords = Math.max(1, Math.floor(Number(options.minWords) || DEFAULT_PART_MIN_WORDS));
    const maxWords = Math.max(minWords, Math.floor(Number(options.maxWords) || DEFAULT_PART_MAX_WORDS));
    const targetWords = Math.max(minWords, Math.min(maxWords, Math.floor(Number(options.targetWords) || DEFAULT_PART_TARGET_WORDS)));
    return totalWords > 0 ? choosePartCount(totalWords, minWords, maxWords, targetWords) : 0;
  }

  function wordIndexAt(wordStarts, offset) {
    let low = 0;
    let high = wordStarts.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (wordStarts[middle] < offset) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  function nearestCandidate(candidates, target, minWords, maxWords, startWord) {
    let best = null;
    let bestDistance = Infinity;
    // Offsets and word indices are ordered. Skip previous parts without copying the list.
    let low=0, high=candidates.length;
    while (low<high) {
      const mid=(low+high)>>>1;
      if (candidates[mid].wordIndex < startWord+minWords) low=mid+1;
      else high=mid;
    }
    for (let i=low;i<candidates.length;i++) {
      const candidate=candidates[i];
      const partWords = candidate.wordIndex - startWord;
      if (partWords > maxWords) break;
      const distance = Math.abs(partWords - target);
      if (distance < bestDistance) {
        best = candidate;
        bestDistance = distance;
      }
      if (partWords >= target) break;
    }
    return best;
  }

  function nearestWordBoundary(wordStarts, startWord, startOffset, target, minWords, maxWords) {
    const minIndex = Math.max(startWord + 1, startWord + Math.ceil(minWords));
    const maxIndex = Math.min(wordStarts.length - 1, startWord + Math.floor(maxWords));
    if (minIndex > maxIndex) return null;
    const wordIndex = Math.max(minIndex, Math.min(maxIndex, Math.round(startWord + target)));
    const offset = wordStarts[wordIndex];
    return offset > startOffset ? { offset, wordIndex } : null;
  }

  function findChapterPartition(chapterCandidates, totalWords, partCount, minWords, maxWords, targetWords) {
    if (!chapterCandidates.length || partCount < 2) return null;
    const average = totalWords / partCount;
    const relaxedMin = Math.min(minWords, Math.max(1, Math.floor(average * 0.9)));
    const relaxedMax = Math.max(maxWords, Math.ceil(average * 1.1));
    const tolerance = Math.max(1_000, Math.floor(maxWords * 0.02));
    const cuts = [];
    let startWord = 0;

    for (let partIndex = 0; partIndex < partCount - 1; partIndex++) {
      const partsLeft = partCount - partIndex;
      const remainingWords = totalWords - startWord;
      const target = remainingWords / partsLeft;
      let lower = Math.max(relaxedMin, remainingWords - relaxedMax * (partsLeft - 1));
      let upper = Math.min(relaxedMax, remainingWords - relaxedMin * (partsLeft - 1));
      if (lower > upper) return null;
      const chosen = nearestCandidate(chapterCandidates, target, Math.max(1, lower - tolerance), upper + tolerance, startWord);
      if (!chosen) return null;
      cuts.push(chosen);
      startWord = chosen.wordIndex;
    }

    const lastWords = totalWords - startWord;
    if (lastWords < relaxedMin - tolerance || lastWords > relaxedMax + tolerance) return null;
    return cuts;
  }

  /**
   * Split a single TXT into contiguous parts. Chapter boundaries are preferred;
   * paragraph boundaries are the fallback, then whitespace boundaries. No text
   * is normalized or discarded, so joining the returned content recreates input.
   */
  function splitIntoStoryParts(value, options = {}) {
    const text = normalizeText(value);
    const minWords = Math.max(1, Math.floor(Number(options.minWords) || DEFAULT_PART_MIN_WORDS));
    const maxWords = Math.max(minWords, Math.floor(Number(options.maxWords) || DEFAULT_PART_MAX_WORDS));
    const targetWords = Math.max(minWords, Math.min(maxWords, Math.floor(Number(options.targetWords) || DEFAULT_PART_TARGET_WORDS)));
    const totalWords = countWords(text);
    if (!totalWords) return [];
    if (totalWords <= maxWords) {
      return [{ index: 0, total: 1, start: 0, end: text.length, words: totalWords, content: text }];
    }

    const partCount = choosePartCount(totalWords, minWords, maxWords, targetWords);
    if (partCount === 1) {
      return [{ index: 0, total: 1, start: 0, end: text.length, words: totalWords, content: text }];
    }
    const wordStarts = new Uint32Array(totalWords);
    let word=0;
    for (const match of text.matchAll(/\S+/gu)) wordStarts[word++]=match.index;
    const chapterCandidates = [];
    const headingPattern = /^[ \t]*(?:#{1,6}[ \t]*)?((?:chương|chapter|hồi|phần|quyển|tập)[ \t]+[^\n]{1,100})[ \t]*$/gimu;
    for (const match of text.matchAll(headingPattern)) {
      if (match.index > 0) chapterCandidates.push({ offset: match.index, wordIndex: wordIndexAt(wordStarts, match.index) });
    }

    const chapterCuts = findChapterPartition(chapterCandidates, totalWords, partCount, minWords, maxWords, targetWords);
    if (chapterCuts) {
      const boundaries = [{ offset: 0, wordIndex: 0 }, ...chapterCuts, { offset: text.length, wordIndex: totalWords }];
      return boundaries.slice(0, -1).map((boundary, index) => {
        const next = boundaries[index + 1];
        return {
          index, total: partCount, start: boundary.offset, end: next.offset,
          words: next.wordIndex - boundary.wordIndex,
          content: text.slice(boundary.offset, next.offset)
        };
      });
    }

    const paragraphCandidates = [];
    const paragraphPattern = /\n(?:[ \t]*\n)+/gu;
    for (const match of text.matchAll(paragraphPattern)) {
      const offset = match.index + match[0].length;
      if (offset > 0 && offset < text.length) paragraphCandidates.push({ offset, wordIndex: wordIndexAt(wordStarts, offset) });
    }

    // If all parts cannot be made from whole chapters, use paragraph boundaries
    // first, then whitespace. This avoids leaving one oversized final part.
    const parts = [];
    let startOffset = 0;
    let startWord = 0;

    for (let partIndex = 0; partIndex < partCount - 1; partIndex++) {
      const partsLeft = partCount - partIndex;
      const remainingWords = totalWords - startWord;
      const target = remainingWords / partsLeft;
      let lower = Math.max(minWords, remainingWords - maxWords * (partsLeft - 1));
      let upper = Math.min(maxWords, remainingWords - minWords * (partsLeft - 1));
      if (lower > upper) {
        // No exact 50k–60k partition exists for this total. Keep the chosen
        // number of parts balanced around their average instead of forcing an
        // early part to 60k and leaving an unnecessarily large final part.
        const tolerance = Math.max(1_000, Math.floor(target * 0.1));
        lower = Math.max(1, Math.floor(target - tolerance));
        upper = Math.min(remainingWords - 1, Math.ceil(target + tolerance));
      }

      let chosen = nearestCandidate(paragraphCandidates, target, lower, upper, startWord);

      // Final fallback uses the word-start index directly instead of allocating
      // one object for every word in a large TXT file.
      if (!chosen) chosen = nearestWordBoundary(wordStarts, startWord, startOffset, target, lower, upper);
      if (!chosen || chosen.offset <= startOffset) break;

      const partWords = chosen.wordIndex - startWord;
      parts.push({ index: parts.length, total: partCount, start: startOffset, end: chosen.offset, words: partWords, content: text.slice(startOffset, chosen.offset) });
      startOffset = chosen.offset;
      startWord = chosen.wordIndex;
    }

    if (startOffset < text.length) {
      parts.push({ index: parts.length, total: parts.length + 1, start: startOffset, end: text.length, words: totalWords - startWord, content: text.slice(startOffset) });
    }

    // Fill final metadata after all boundaries are known.
    return parts.map((part, index) => ({ ...part, index, total: parts.length }));
  }

  function countChapters(value) {
    const text=normalizeText(value);
    let count=0;
    for (const match of text.matchAll(/[^\n]+/gu)) {
      if (HEADING_RE.test(match[0])) count++;
    }
    return count || (text ? 1 : 0);
  }

  return {
    normalizeText, normalizeTitle, parseChapterSections, appendChapters, countChapters,
    countWords, estimatePartCount, splitIntoStoryParts,
    DEFAULT_PART_MIN_WORDS, DEFAULT_PART_MAX_WORDS, DEFAULT_PART_TARGET_WORDS
  };
});
