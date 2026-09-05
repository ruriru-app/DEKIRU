(function (global) {
  "use strict";

  const ACCEPTED_EXTENSIONS = new Set(["bmp", "png", "jpg", "jpeg", "webp"]);

  function extensionOf(name) {
    const match = String(name || "").toLowerCase().match(/\.([^.]+)$/);
    return match ? match[1] : "";
  }

  function isAcceptedImage(file) {
    return ACCEPTED_EXTENSIONS.has(extensionOf(file && file.name));
  }

  function outputName(startText, index) {
    const raw = String(startText ?? "").trim();
    if (!/^\d+$/.test(raw)) {
      throw new Error("開始番号は、0以上の数字だけで入力してください。");
    }

    const start = Number(raw);
    if (!Number.isSafeInteger(start)) {
      throw new Error("開始番号が大きすぎます。もう少し小さい数字を入力してください。");
    }

    const value = start + Number(index || 0);
    if (!Number.isSafeInteger(value)) {
      throw new Error("連番が扱える範囲を超えています。");
    }

    return `${String(value).padStart(raw.length, "0")}.png`;
  }

  function sortItems(items, order) {
    const copy = Array.from(items || []);
    if (order === "selected") {
      return copy.sort((a, b) => a.selectedIndex - b.selectedIndex);
    }

    if (order === "name") {
      return copy.sort((a, b) =>
        a.file.name.localeCompare(b.file.name, "ja", { numeric: true, sensitivity: "base" })
      );
    }

    return copy.sort((a, b) => {
      const dateDiff = Number(a.file.lastModified || 0) - Number(b.file.lastModified || 0);
      if (dateDiff !== 0) return dateDiff;
      return a.file.name.localeCompare(b.file.name, "ja", { numeric: true, sensitivity: "base" });
    });
  }

  function buildUnitRanges(startText, itemCount, units) {
    const raw = String(startText ?? "").trim();
    try {
      outputName(raw, 0);
    } catch (error) {
      return { valid: false, ranges: [], error: error.message };
    }
    if (!Number.isInteger(itemCount) || itemCount < 1) {
      return { valid: false, ranges: [], error: "問題画像を選んでください。" };
    }

    const first = Number(raw);
    const last = first + itemCount - 1;
    const parsed = [];
    for (const unit of units || []) {
      const unitRaw = String(unit.start ?? "").trim();
      if (!/^\d+$/.test(unitRaw)) {
        return { valid: false, ranges: [], error: "単元の開始番号は数字で入力してください。" };
      }
      const start = Number(unitRaw);
      if (!Number.isSafeInteger(start) || start < first || start > last) {
        const firstLabel = outputName(raw, 0).replace(".png", "");
        const lastLabel = outputName(raw, itemCount - 1).replace(".png", "");
        return { valid: false, ranges: [], error: `単元の開始番号は ${firstLabel}～${lastLabel} の範囲で入力してください。` };
      }
      parsed.push({ ...unit, numericStart: start });
    }

    parsed.sort((a, b) => a.numericStart - b.numericStart);
    if (parsed.length === 0 || parsed[0].numericStart !== first) {
      const firstLabel = outputName(raw, 0).replace(".png", "");
      return { valid: false, ranges: [], error: `最初の単元は問題 ${firstLabel} から始めてください。` };
    }
    for (let i = 1; i < parsed.length; i += 1) {
      if (parsed[i].numericStart === parsed[i - 1].numericStart) {
        return { valid: false, ranges: [], error: "同じ開始番号の単元が重複しています。" };
      }
    }

    const ranges = parsed.map((unit, index) => ({
      ...unit,
      end: index + 1 < parsed.length ? parsed[index + 1].numericStart - 1 : last,
    }));
    return { valid: true, ranges, error: "" };
  }

  function detectImageKind(bytes, fileName) {
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
    if (
      data.length >= 8 &&
      data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47 &&
      data[4] === 0x0d && data[5] === 0x0a && data[6] === 0x1a && data[7] === 0x0a
    ) return "png";
    if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "jpg";
    if (data.length >= 2 && data[0] === 0x42 && data[1] === 0x4d) return "bmp";
    if (
      data.length >= 12 &&
      data[0] === 0x52 && data[1] === 0x49 && data[2] === 0x46 && data[3] === 0x46 &&
      data[8] === 0x57 && data[9] === 0x45 && data[10] === 0x42 && data[11] === 0x50
    ) return "webp";
    const ext = extensionOf(fileName);
    return ext === "jpeg" ? "jpg" : ext;
  }

  function readBmp(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    if (view.byteLength < 26 || view.getUint16(0, true) !== 0x4d42) {
      throw new Error("BMPファイルとして読み込めませんでした。");
    }

    const pixelOffset = view.getUint32(10, true);
    const dibSize = view.getUint32(14, true);
    let width;
    let rawHeight;
    let bitsPerPixel;
    let compression = 0;
    let colorsUsed = 0;
    let paletteEntrySize = 4;

    if (dibSize === 12) {
      width = view.getUint16(18, true);
      rawHeight = view.getUint16(20, true);
      bitsPerPixel = view.getUint16(24, true);
      paletteEntrySize = 3;
    } else if (dibSize >= 40) {
      width = view.getInt32(18, true);
      rawHeight = view.getInt32(22, true);
      bitsPerPixel = view.getUint16(28, true);
      compression = view.getUint32(30, true);
      colorsUsed = view.getUint32(46, true);
    } else {
      throw new Error(`このBMP形式（ヘッダー ${dibSize}）にはまだ対応していません。`);
    }

    if (width <= 0 || rawHeight === 0) {
      throw new Error("BMPの画像サイズが正しくありません。");
    }
    if (![1, 4, 8, 16, 24, 32].includes(bitsPerPixel)) {
      throw new Error(`このBMPの色数（${bitsPerPixel}bit）には対応していません。`);
    }
    if (![0, 3].includes(compression)) {
      throw new Error("圧縮BMPには対応していません。Adobeで通常のBMPとして保存し直してください。");
    }
    if (compression === 3 && ![16, 32].includes(bitsPerPixel)) {
      throw new Error("このBMPの圧縮方式には対応していません。");
    }

    const topDown = rawHeight < 0;
    const height = Math.abs(rawHeight);
    const pixels = new Uint8ClampedArray(width * height * 4);
    const rowStride = Math.floor((bitsPerPixel * width + 31) / 32) * 4;

    if (pixelOffset + rowStride * height > view.byteLength) {
      throw new Error("BMPの画像データが途中で切れています。");
    }

    const palette = [];
    if (bitsPerPixel <= 8) {
      const paletteCount = colorsUsed || 2 ** bitsPerPixel;
      const paletteStart = 14 + dibSize;
      for (let i = 0; i < paletteCount; i += 1) {
        const offset = paletteStart + i * paletteEntrySize;
        if (offset + paletteEntrySize > pixelOffset) break;
        palette.push([
          view.getUint8(offset + 2),
          view.getUint8(offset + 1),
          view.getUint8(offset),
          255,
        ]);
      }
    }

    let redMask = bitsPerPixel === 16 ? 0x7c00 : 0x00ff0000;
    let greenMask = bitsPerPixel === 16 ? 0x03e0 : 0x0000ff00;
    let blueMask = bitsPerPixel === 16 ? 0x001f : 0x000000ff;
    let alphaMask = 0;
    if (compression === 3) {
      const maskOffset = 14 + 40;
      redMask = view.getUint32(maskOffset, true);
      greenMask = view.getUint32(maskOffset + 4, true);
      blueMask = view.getUint32(maskOffset + 8, true);
      if (dibSize >= 56) alphaMask = view.getUint32(maskOffset + 12, true);
    }

    const maskValue = (value, mask, fallback) => {
      if (!mask) return fallback;
      let shift = 0;
      let shiftedMask = mask >>> 0;
      while ((shiftedMask & 1) === 0) {
        shiftedMask >>>= 1;
        shift += 1;
      }
      const max = shiftedMask;
      return Math.round((((value & mask) >>> shift) / max) * 255);
    };

    for (let y = 0; y < height; y += 1) {
      const sourceY = topDown ? y : height - 1 - y;
      const rowOffset = pixelOffset + sourceY * rowStride;
      for (let x = 0; x < width; x += 1) {
        const target = (y * width + x) * 4;
        let rgba;

        if (bitsPerPixel === 32) {
          const source = rowOffset + x * 4;
          if (compression === 3) {
            const value = view.getUint32(source, true);
            rgba = [
              maskValue(value, redMask, 0),
              maskValue(value, greenMask, 0),
              maskValue(value, blueMask, 0),
              alphaMask ? maskValue(value, alphaMask, 255) : 255,
            ];
          } else {
            const alpha = view.getUint8(source + 3);
            rgba = [view.getUint8(source + 2), view.getUint8(source + 1), view.getUint8(source), alpha || 255];
          }
        } else if (bitsPerPixel === 24) {
          const source = rowOffset + x * 3;
          rgba = [view.getUint8(source + 2), view.getUint8(source + 1), view.getUint8(source), 255];
        } else if (bitsPerPixel === 16) {
          const value = view.getUint16(rowOffset + x * 2, true);
          rgba = [
            maskValue(value, redMask, 0),
            maskValue(value, greenMask, 0),
            maskValue(value, blueMask, 0),
            alphaMask ? maskValue(value, alphaMask, 255) : 255,
          ];
        } else {
          let index;
          if (bitsPerPixel === 8) {
            index = view.getUint8(rowOffset + x);
          } else if (bitsPerPixel === 4) {
            const packed = view.getUint8(rowOffset + Math.floor(x / 2));
            index = x % 2 === 0 ? packed >>> 4 : packed & 0x0f;
          } else {
            const packed = view.getUint8(rowOffset + Math.floor(x / 8));
            index = (packed >>> (7 - (x % 8))) & 1;
          }
          rgba = palette[index] || [0, 0, 0, 255];
        }

        pixels[target] = rgba[0];
        pixels[target + 1] = rgba[1];
        pixels[target + 2] = rgba[2];
        pixels[target + 3] = rgba[3];
      }
    }

    return { width, height, pixels };
  }

  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let value = n;
      for (let k = 0; k < 8; k += 1) {
        value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
      }
      table[n] = value >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i += 1) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function dosDateTime(date) {
    const safeDate = date instanceof Date && !Number.isNaN(date.valueOf()) ? date : new Date();
    const year = Math.max(1980, safeDate.getFullYear());
    const time = (safeDate.getHours() << 11) | (safeDate.getMinutes() << 5) | Math.floor(safeDate.getSeconds() / 2);
    const day = (year - 1980) << 9 | (safeDate.getMonth() + 1) << 5 | safeDate.getDate();
    return { time, day };
  }

  function makeZip(entries) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let localOffset = 0;

    for (const entry of entries) {
      const nameBytes = encoder.encode(entry.name);
      const data = entry.data instanceof Uint8Array ? entry.data : new Uint8Array(entry.data);
      const crc = crc32(data);
      const stamp = dosDateTime(entry.date || new Date());

      const local = new Uint8Array(30 + nameBytes.length);
      const localView = new DataView(local.buffer);
      localView.setUint32(0, 0x04034b50, true);
      localView.setUint16(4, 20, true);
      localView.setUint16(6, 0x0800, true);
      localView.setUint16(8, 0, true);
      localView.setUint16(10, stamp.time, true);
      localView.setUint16(12, stamp.day, true);
      localView.setUint32(14, crc, true);
      localView.setUint32(18, data.length, true);
      localView.setUint32(22, data.length, true);
      localView.setUint16(26, nameBytes.length, true);
      localView.setUint16(28, 0, true);
      local.set(nameBytes, 30);

      const central = new Uint8Array(46 + nameBytes.length);
      const centralView = new DataView(central.buffer);
      centralView.setUint32(0, 0x02014b50, true);
      centralView.setUint16(4, 20, true);
      centralView.setUint16(6, 20, true);
      centralView.setUint16(8, 0x0800, true);
      centralView.setUint16(10, 0, true);
      centralView.setUint16(12, stamp.time, true);
      centralView.setUint16(14, stamp.day, true);
      centralView.setUint32(16, crc, true);
      centralView.setUint32(20, data.length, true);
      centralView.setUint32(24, data.length, true);
      centralView.setUint16(28, nameBytes.length, true);
      centralView.setUint16(30, 0, true);
      centralView.setUint16(32, 0, true);
      centralView.setUint16(34, 0, true);
      centralView.setUint16(36, 0, true);
      centralView.setUint32(38, 0, true);
      centralView.setUint32(42, localOffset, true);
      central.set(nameBytes, 46);

      localParts.push(local, data);
      centralParts.push(central);
      localOffset += local.length + data.length;
    }

    const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
    const end = new Uint8Array(22);
    const endView = new DataView(end.buffer);
    endView.setUint32(0, 0x06054b50, true);
    endView.setUint16(4, 0, true);
    endView.setUint16(6, 0, true);
    endView.setUint16(8, entries.length, true);
    endView.setUint16(10, entries.length, true);
    endView.setUint32(12, centralSize, true);
    endView.setUint32(16, localOffset, true);
    endView.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, end], { type: "application/zip" });
  }

  function readStoredZip(source) {
    const bytes = source instanceof Uint8Array ? source : new Uint8Array(source);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const entries = new Map();
    let offset = 0;

    while (offset + 4 <= bytes.length) {
      const signature = view.getUint32(offset, true);
      if (signature === 0x02014b50 || signature === 0x06054b50) break;
      if (signature !== 0x04034b50 || offset + 30 > bytes.length) {
        throw new Error("DEKIRU作業データの形式を確認してください。");
      }

      const flags = view.getUint16(offset + 6, true);
      const method = view.getUint16(offset + 8, true);
      const expectedCrc = view.getUint32(offset + 14, true);
      const compressedSize = view.getUint32(offset + 18, true);
      const originalSize = view.getUint32(offset + 22, true);
      const nameLength = view.getUint16(offset + 26, true);
      const extraLength = view.getUint16(offset + 28, true);
      if ((flags & 0x0001) !== 0 || (flags & 0x0008) !== 0 || method !== 0 || compressedSize !== originalSize) {
        throw new Error("この作業データは現在のDEKIRUノートでは開けません。");
      }

      const nameStart = offset + 30;
      const dataStart = nameStart + nameLength + extraLength;
      const dataEnd = dataStart + compressedSize;
      if (dataStart > bytes.length || dataEnd > bytes.length) {
        throw new Error("DEKIRU作業データが途中で切れています。");
      }

      const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
      if (!name || entries.has(name)) throw new Error("DEKIRU作業データ内のファイル名を確認してください。");
      const data = bytes.slice(dataStart, dataEnd);
      if (crc32(data) !== expectedCrc) throw new Error(`作業データ内の「${name}」が破損しています。`);
      entries.set(name, data);
      if (entries.size > 10000) throw new Error("作業データ内のファイル数が多すぎます。");
      offset = dataEnd;
    }

    if (entries.size === 0) throw new Error("DEKIRU作業データの中身が見つかりません。");
    return entries;
  }

  function csvCell(value) {
    const text = String(value ?? "");
    if (/[",\r\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
    return text;
  }

  function makeCsv(headers, rows) {
    const lines = [headers, ...rows].map((row) => row.map(csvCell).join(","));
    return `\ufeff${lines.join("\r\n")}\r\n`;
  }

  function parseCsv(csvText) {
    const text = String(csvText ?? "").replace(/^\ufeff/, "");
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;

    for (let index = 0; index < text.length; index += 1) {
      const character = text[index];
      if (quoted) {
        if (character === '"') {
          if (text[index + 1] === '"') {
            field += '"';
            index += 1;
          } else {
            quoted = false;
          }
        } else {
          field += character;
        }
        continue;
      }

      if (character === '"') {
        quoted = true;
      } else if (character === ",") {
        row.push(field);
        field = "";
      } else if (character === "\n" || character === "\r") {
        if (character === "\r" && text[index + 1] === "\n") index += 1;
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
      } else {
        field += character;
      }
    }

    if (quoted) throw new Error("CSVの引用符が閉じられていません。");
    if (field !== "" || row.length > 0) {
      row.push(field);
      rows.push(row);
    }
    while (rows.length > 0 && rows[rows.length - 1].every((value) => value === "")) rows.pop();
    return rows;
  }

  global.DEKIRUCore = Object.freeze({
    ACCEPTED_EXTENSIONS,
    extensionOf,
    isAcceptedImage,
    outputName,
    sortItems,
    buildUnitRanges,
    detectImageKind,
    readBmp,
    crc32,
    makeZip,
    readStoredZip,
    csvCell,
    makeCsv,
    parseCsv,
  });
})(typeof window !== "undefined" ? window : globalThis);
