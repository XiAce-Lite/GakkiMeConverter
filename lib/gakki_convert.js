/**
 * Gakki.me DOM → ChordPro converter (browser / content-script).
 * Exposes GakkiConvert on globalThis for content_gakki.js.
 */
(function (global) {
  const MEASURE_SEP = /[/／]/;
  const SPACE_SPLIT = /[\s\u00a0　]+/;
  const CJK_RE = /[\u3040-\u9fff\uff00-\uffef]/;

  function normalizeChordName(raw) {
    let chord = String(raw || "").trim();
    if (!chord) {
      return "";
    }

    chord = chord.replace(/♭/g, "b").replace(/♯/g, "#");

    const onMatch = chord.match(/^(.+?)on(.+)$/i);
    if (onMatch) {
      const base = onMatch[1].replace(/♭/g, "b").replace(/♯/g, "#");
      const bass = onMatch[2].replace(/♭/g, "b").replace(/♯/g, "#");
      chord = `${base}/${bass}`;
    }

    return chord;
  }

  function visualWidth(text) {
    let width = 0;
    for (const ch of text) {
      width += CJK_RE.test(ch) ? 2 : 1;
    }
    return width;
  }

  function parseTitleArtist(doc) {
    const tit = doc.querySelector(".tit")?.textContent?.trim() || "";
    const match = tit.match(/「(.+?)」\s*(.*)/);
    if (match) {
      return {
        title: match[1].trim(),
        artist: match[2].trim()
      };
    }
    return { title: tit, artist: "" };
  }

  function parseCredits(doc) {
    const data = doc.querySelector(".data")?.textContent?.trim() || "";
    const lyricist = (data.match(/作詞[　\s]*([^　\s]+)/) || [])[1] || "";
    const composer = (data.match(/作曲[　\s]*([^　\s]+)/) || [])[1] || "";
    return { lyricist, composer };
  }

  function buildSubtitle(artist, lyricist, composer) {
    if (!artist && !lyricist && !composer) {
      return "";
    }

    if (lyricist && composer && lyricist === composer) {
      return `{subtitle:歌：${artist}　作詞・作曲：${composer}}`;
    }

    const lyricPart = lyricist ? `　作詞：${lyricist}` : "";
    const composerPart = composer ? `　作曲：${composer}` : "";
    return `{subtitle:歌：${artist}${lyricPart}${composerPart}}`;
  }

  function tryExtractKey(doc) {
    const candidates = [
      doc.querySelector("[data-key]")?.getAttribute("data-key"),
      doc.querySelector("#key")?.textContent,
      doc.querySelector(".key")?.textContent
    ];

    for (const value of candidates) {
      const text = String(value || "").trim();
      const match = text.match(/^([A-G](?:#|b)?)$/i);
      if (match) {
        return normalizeChordName(match[1]);
      }
    }

    const bodyText = doc.body?.textContent || "";
    const labeled = bodyText.match(/(?:原曲キー|キー|Key)[：:\s]*([A-G](?:#|b)?)/i);
    if (labeled) {
      return normalizeChordName(labeled[1]);
    }

    return null;
  }

  function isChordParagraph(p) {
    return !!p.querySelector("span.blue");
  }

  function isMeasureParagraph(p) {
    if (!isChordParagraph(p)) {
      return false;
    }
    const text = p.textContent || "";
    return MEASURE_SEP.test(text);
  }

  function extractChordsFromSegment(segment) {
    return segment
      .trim()
      .split(SPACE_SPLIT)
      .map((token) => normalizeChordName(token))
      .filter(Boolean);
  }

  function splitMeasureParagraph(p) {
    const text = (p.textContent || "").replace(/\r/g, "");
    return text
      .split(MEASURE_SEP)
      .map(extractChordsFromSegment)
      .filter((chords) => chords.length > 0);
  }

  function formatMeasureContent(chords) {
    if (chords.length === 0) {
      return null;
    }
    if (chords.length === 1) {
      return `[${chords[0]}]---- ----`;
    }
    if (chords.length === 2) {
      return `[${chords[0]}]---- [${chords[1]}]----`;
    }
    return chords.map((chord) => `[${chord}]`).join(" ");
  }

  function formatMeasureLines(measures) {
    const lines = [];
    for (let index = 0; index < measures.length; index += 4) {
      const chunk = measures.slice(index, index + 4);
      const parts = chunk.map(formatMeasureContent).filter(Boolean);
      if (parts.length > 0) {
        lines.push(`| ${parts.join(" | ")} |`);
      }
    }
    return lines;
  }

  function walkChordTokens(node, tokens) {
    if (!node) {
      return;
    }

    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent || "";
      for (const ch of text) {
        if (ch === " " || ch === "\u00a0" || ch === "　") {
          tokens.push({ type: "space", text: ch });
        } else if (ch.trim()) {
          tokens.push({ type: "text", text: ch });
        }
      }
      return;
    }

    if (node.nodeName === "U") {
      const chord = normalizeChordName(node.textContent || "");
      if (chord) {
        tokens.push({ type: "chord", text: chord });
      }
      return;
    }

    node.childNodes.forEach((child) => walkChordTokens(child, tokens));
  }

  function parseInlineChordPositions(p) {
    const span = p.querySelector("span.blue");
    if (!span) {
      return [];
    }

    const tokens = [];
    walkChordTokens(span, tokens);

    let column = 0;
    const placed = [];

    for (const token of tokens) {
      if (token.type === "chord") {
        placed.push({ column, chord: token.text });
        column += Math.max(visualWidth(token.text), 2);
        continue;
      }

      if (token.type === "space") {
        if (token.text === "　") {
          column += 2;
        } else {
          column += 1;
        }
        continue;
      }

      column += visualWidth(token.text);
    }

    return placed;
  }

  function applyChordsToLyric(lyric, chordPositions) {
    if (!chordPositions.length) {
      return lyric;
    }

    const units = [];
    let column = 0;

    for (const ch of lyric) {
      const width = CJK_RE.test(ch) ? 2 : 1;
      units.push({ ch, column, width });
      column += width;
    }

    const sorted = [...chordPositions].sort((a, b) => b.column - a.column);
    let output = lyric;

    for (const { column: targetColumn, chord } of sorted) {
      let accumulated = 0;
      let index = 0;

      for (let i = 0; i < units.length; i += 1) {
        if (accumulated >= targetColumn) {
          index = i;
          break;
        }
        accumulated += units[i].width;
        index = i + 1;
      }

      let position = 0;
      for (let i = 0; i < index && i < units.length; i += 1) {
        position += units[i].ch.length;
      }

      output = output.slice(0, position) + `[${chord}]` + output.slice(position);
    }

    return output;
  }

  function normalizeLyricText(text) {
    return String(text || "").replace(/\u00a0/g, " ").trim();
  }

  function convertChordArea(chordArea) {
    const paragraphs = Array.from(chordArea.querySelectorAll(":scope > p"));
    const lines = [];
    let pendingInline = null;

    for (const paragraph of paragraphs) {
      if (isMeasureParagraph(paragraph)) {
        pendingInline = null;
        const measures = splitMeasureParagraph(paragraph);
        lines.push(...formatMeasureLines(measures));
        continue;
      }

      if (isChordParagraph(paragraph)) {
        pendingInline = parseInlineChordPositions(paragraph);
        continue;
      }

      const lyric = normalizeLyricText(paragraph.textContent);
      if (!lyric) {
        continue;
      }

      if (pendingInline) {
        lines.push(applyChordsToLyric(lyric, pendingInline));
        pendingInline = null;
      } else {
        lines.push(lyric);
      }
    }

    return lines;
  }

  function convertDocument(doc) {
    const chordArea = doc.querySelector("#chord_area");
    if (!chordArea) {
      return {
        ok: false,
        error:
          "コード譜エリア (#chord_area) が見つかりません。コード名表示に切り替えてから再度お試しください。"
      };
    }

    const { title, artist } = parseTitleArtist(doc);
    const { lyricist, composer } = parseCredits(doc);
    const subtitle = buildSubtitle(artist, lyricist, composer);
    const key = tryExtractKey(doc);
    const bodyLines = convertChordArea(chordArea);

    if (bodyLines.length === 0) {
      return {
        ok: false,
        error: "変換できるコード譜行がありませんでした。"
      };
    }

    const header = [`{title: ${title}}`];
    if (subtitle) {
      header.push(subtitle);
    }
    if (key) {
      header.push(`{key:${key}}`);
    }

    const chordpro = [...header, "", ...bodyLines].join("\n");
    return { ok: true, chordpro, title, artist };
  }

  const api = {
    normalizeChordName,
    convertDocument,
    convertChordArea,
    formatMeasureLines,
    applyChordsToLyric
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    global.GakkiConvert = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
