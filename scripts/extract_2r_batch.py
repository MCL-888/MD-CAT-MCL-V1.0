#!/usr/bin/env python3
"""
MD Catálogos — Extractor por lotes para catálogos 2R traducidos (MD SUITE MCL)
------------------------------------------------------------------------------
Soporta los 3 formatos detectados en catálogos 2R traducidos:
  1. Pliego horizontal (diagrama izquierdo + tabla overlay MD SUITE MCL derecha)
  2. Doble lámina por pliego (mitad izq. y der., diagrama arriba + tabla abajo)
  3. Suplementos de colores/partes pintadas (ej. N160 nuevos colores)

Características:
  - Extrae directamente de la capa semántica MD SUITE MCL (código azul, ES verde, EN slate),
    evitando 100% duplicación con la tabla inglesa subyacente.
  - Detecta columnas dinámicas de cantidad por catálogo/lámina (Cant., Tamb./Disco, ES/KS, etc.).
  - Deduplica diagramas WebP HD por lámina y hash perceptual.
  - Extrae Kit List y Amendment Sheet cuando existen.
  - Genera `catalog_index_2r.json` y actualiza `catalog_manifest.json` sin tocar `catalog_index.json` (3R/4R).
  - Permite ejecutar en modo incremental (`--merge`) para agregar nuevos catálogos después.

Uso:
  python3 scripts/extract_2r_batch.py <carpeta_o_pdf> --out ./public/catalog-data [--merge]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
from concurrent.futures import ProcessPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pymupdf
from PIL import Image

FIG_NO_RE = re.compile(r"^\d{1,3}[a-zA-Z]?$")
LAMINA_RE = re.compile(r"L[ÁA]MINA\s+(\d+[a-zA-Z]?)", re.IGNORECASE)
PLATE_NUM_PREFIX_RE = re.compile(r"^(\d+[a-zA-Z]?)\.\s+(.+)$")
DASH_ONLY_RE = re.compile(r"^[\-\–\—\s\.]+$")


def normalize_code(raw: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", (raw or "").strip().upper())


def is_valid_part_code(raw: str) -> bool:
    code = normalize_code(raw)
    if len(code) < 6 or len(code) > 14:
        return False
    if not re.match(r"^[A-Z0-9]{6,14}$", code):
        return False
    return len(re.findall(r"\d", code)) >= 4


def normalize_qty(q: str) -> str:
    val = (q or "").strip()
    if val in ("", "-", "--", "–", "—"):
        return "-"
    return val


def rgb_tuple(color_int: int) -> tuple[int, int, int]:
    return ((color_int >> 16) & 255, (color_int >> 8) & 255, color_int & 255)


def is_blue_code(span: dict) -> bool:
    if not span.get("font", "").startswith("Helvetica"):
        return False
    r, g, b = rgb_tuple(span.get("color", 0))
    return r < 35 and 70 <= g <= 115 and b > 195


def is_green_es_text(span: dict) -> bool:
    if not span.get("font", "").startswith("Helvetica"):
        return False
    r, g, b = rgb_tuple(span.get("color", 0))
    # Dark green descEs (0x0f7a3d / 0x0e793d) or ES pill (0x15803d)
    return r < 35 and 105 <= g <= 145 and 45 <= b <= 85


def is_white_text(span: dict) -> bool:
    r, g, b = rgb_tuple(span.get("color", 0))
    return r > 240 and g > 240 and b > 240


def is_overlay_font(span: dict) -> bool:
    f = span.get("font", "")
    return f == "Helvetica" or f == "Helvetica-Bold"


def slugify_catalog_id(filename: str) -> str:
    stem = Path(filename).stem
    # Remove trailing _ES and leading Copia de / SPC
    stem = re.sub(r"_ES$", "", stem, flags=re.IGNORECASE)
    stem = re.sub(r"^Copia\s+de\s+", "", stem, flags=re.IGNORECASE)
    stem = re.sub(r"^SPC\s+", "", stem, flags=re.IGNORECASE)
    stem = stem.lower()
    stem = re.sub(r"[^a-z0-9]+", "_", stem).strip("_")
    return f"2r_{stem}" if not stem.startswith("2r_") else stem


def prettify_catalog_name(filename: str) -> tuple[str, str]:
    stem = Path(filename).stem
    stem = re.sub(r"_ES$", "", stem, flags=re.IGNORECASE)
    stem = re.sub(r"^Copia\s+de\s+", "", stem, flags=re.IGNORECASE)
    stem = re.sub(r"^SPC\s+", "", stem, flags=re.IGNORECASE)
    stem = re.sub(r"Pulsar-PULSAR\s+", "Pulsar ", stem, flags=re.IGNORECASE)
    stem = re.sub(r"\s*-\s*C\.A\.", " C.A.", stem, flags=re.IGNORECASE)
    stem = re.sub(r"\s+", " ", stem).strip(" -_")
    # Extract revision/year if present
    rev = ""
    m = re.search(r"\((\d{4}(?:\s+\d{2}(?:\s+\d{2})?)?)\)", stem)
    if m:
        rev = m.group(1).replace(" ", "-")
    else:
        m2 = re.search(r"\b(20\d{2})\s+(\d{2})\b", stem)
        if m2:
            rev = f"{m2.group(1)}-{m2.group(2)}"
    # Replace hyphen between brand and model cleanly (e.g. Pulsar-N-160 -> Pulsar N160 / Pulsar N-160)
    stem = re.sub(r"\b(Pulsar|Avenger|Boxer|Dominar)-", r"\1 ", stem)
    stem = re.sub(r"\s{2,}", " ", stem).strip()
    return stem, rev


def detect_family(name: str) -> str:
    low = name.lower()
    if "pulsar" in low or "n160" in low or "n250" in low or "ns200" in low:
        return "Pulsar"
    if "avenger" in low:
        return "Avenger"
    if "boxer" in low:
        return "Boxer"
    if "discover" in low:
        return "Discover"
    if "dominar" in low:
        return "Dominar"
    if "platina" in low:
        return "Platina"
    if re.search(r"\bct\s*100", low):
        return "CT"
    return "Otras 2R"


def get_region_spans(page: pymupdf.Page, clip: pymupdf.Rect) -> list[dict]:
    """Returns flat list of overlay Helvetica spans inside clip with bboxes."""
    d = page.get_text("dict", clip=clip)
    out: list[dict] = []
    for blk in d.get("blocks", []):
        if blk.get("type") != 0:
            continue
        for ln in blk.get("lines", []):
            for sp in ln.get("spans", []):
                txt = sp.get("text", "").strip()
                if not txt:
                    continue
                if not is_overlay_font(sp):
                    continue
                x0, y0, x1, y1 = sp["bbox"]
                out.append(
                    {
                        "text": txt,
                        "font": sp["font"],
                        "size": sp["size"],
                        "color": sp["color"],
                        "x0": x0,
                        "y0": y0,
                        "x1": x1,
                        "y1": y1,
                        "xc": (x0 + x1) / 2.0,
                        "yc": (y0 + y1) / 2.0,
                    }
                )
    return out


def parse_overlay_header(
    spans: list[dict], region: pymupdf.Rect
) -> tuple[str | None, str, str, float, list[tuple[str, float, float]]]:
    """
    Finds plate number, titleEn, titleEs, table header Y, and dynamic column layout
    from the MD SUITE MCL overlay spans inside `region`.
    Returns: (plate_no, title_en, title_es, header_y, columns[(name, x0, x1)])
    """
    plate_no: str | None = None
    title_en = ""
    title_es = ""

    # 1. Locate white table header row containing 'No.' and ('Código' or 'Descripción')
    white_spans = [s for s in spans if is_white_text(s) and s["font"] == "Helvetica-Bold"]

    # Group white spans by Y (within 3pt)
    rows_by_y: list[list[dict]] = []
    for s in sorted(white_spans, key=lambda x: (x["y0"], x["x0"])):
        if not rows_by_y or abs(s["y0"] - rows_by_y[-1][0]["y0"]) > 3.5:
            rows_by_y.append([s])
        else:
            rows_by_y[-1].append(s)

    header_row: list[dict] = []
    for row in rows_by_y:
        joined = " ".join(x["text"] for x in row)
        if ("Código" in joined or "Codigo" in joined) and ("No." in joined or "Descrip" in joined):
            header_row = sorted(row, key=lambda x: x["x0"])
            break

    if not header_row:
        return None, "", "", -1.0, []

    hdr_y_min = min(s["y0"] for s in header_row)
    hdr_y_max = max(s["y1"] for s in header_row)

    # Capture two-line stacked quantity sub-headers (e.g. "Cant." above "150S" / "150F" or "Cruise" / "Street")
    # within +/- 7pt vertically of the main header row
    stacked_band = [
        s for s in white_spans
        if (hdr_y_min - 7.5) <= s["y0"] <= (hdr_y_max + 7.5)
        and s not in header_row
        and not LAMINA_RE.search(s["text"])
        and not re.match(r"^\d+\s*/\s*\d+$", s["text"])
    ]

    header_y = max([hdr_y_max] + [s["y1"] for s in stacked_band])

    # 2. Extract plateNo, titleEn, titleEs from spans above header_y
    top_spans = [s for s in spans if s["y1"] <= hdr_y_min - 2.0]
    for s in sorted(top_spans, key=lambda x: (x["y0"], x["x0"])):
        txt = s["text"]
        m_lam = LAMINA_RE.search(txt)
        if m_lam:
            plate_no = m_lam.group(1)
            continue
        if "MD SUITE" in txt.upper():
            continue
        if re.match(r"^\d+\s*/\s*\d+$", txt):
            continue
        if is_green_es_text(s):
            # Ignore small 'ES' badge
            if txt.upper() == "ES" and s["size"] < 6.5:
                continue
            clean_es = re.sub(r"^ES\s+", "", txt).strip()
            clean_es = re.sub(r"\s*[•·]\s*Pulsar.*$", "", clean_es, flags=re.I).strip()
            title_es = f"{title_es} {clean_es}".strip() if title_es else clean_es
        elif not is_white_text(s) and s["font"] == "Helvetica-Bold" and s["size"] >= 5.5:
            # Could be "53. Painted Parts and Decals" or "Valve"
            m_pref = PLATE_NUM_PREFIX_RE.match(txt)
            if m_pref:
                if not plate_no:
                    plate_no = m_pref.group(1)
                t_part = m_pref.group(2).strip()
                title_en = f"{title_en} {t_part}".strip() if title_en else t_part
            else:
                title_en = f"{title_en} {txt}".strip() if title_en else txt

    # Split merged qty header tokens if e.g. "Tamb. Disco" appears in one span
    expanded_headers: list[tuple[str, float, float]] = []
    for s in header_row:
        t = s["text"].strip()
        if t.lower().startswith("no"):
            expanded_headers.append(("__no__", s["x0"], s["x1"]))
        elif "código" in t.lower() or "codigo" in t.lower():
            expanded_headers.append(("__code__", s["x0"], s["x1"]))
        elif "descrip" in t.lower():
            expanded_headers.append(("__desc__", s["x0"], s["x1"]))
        elif "nota" in t.lower() or "remark" in t.lower():
            expanded_headers.append(("__notes__", s["x0"], s["x1"]))
        else:
            # Qty column(s) — handle merged multi-word column headers like "Tamb. Disco" or "ES KS"
            parts = t.split()
            if len(parts) > 1 and all(len(p) <= 8 for p in parts):
                span_w = (s["x1"] - s["x0"]) / len(parts)
                for idx, p in enumerate(parts):
                    expanded_headers.append((p, s["x0"] + idx * span_w, s["x0"] + (idx + 1) * span_w))
            else:
                expanded_headers.append((t, s["x0"], s["x1"]))

    # If no qty cols found directly on header_row, extract sub-labels from stacked_band (e.g. 150S/150F, Cruise/Street, NS/AS)
    has_qty_on_main = any(not c[0].startswith("__") for c in expanded_headers)
    if not has_qty_on_main and stacked_band:
        desc_hdr = next((c for c in expanded_headers if c[0] == "__desc__"), None)
        notes_hdr = next((c for c in expanded_headers if c[0] == "__notes__"), None)
        min_x = desc_hdr[2] if desc_hdr else region.x0
        max_x = notes_hdr[1] if notes_hdr else region.x1
        # Prefer lower-row specific sub-labels over generic "Cant." wrapper
        qty_candidates = [
            s for s in stacked_band
            if s["x0"] >= min_x - 2.0 and s["x1"] <= max_x + 4.0
        ]
        specific = [s for s in qty_candidates if s["text"].strip().lower() not in ("cant.", "cant", "qty", "qty.")]
        chosen = specific if specific else qty_candidates
        for s in sorted(chosen, key=lambda x: x["x0"]):
            expanded_headers.append((s["text"].strip(), s["x0"], s["x1"]))

    expanded_headers.sort(key=lambda c: c[1])
    return plate_no, title_en, title_es, header_y, expanded_headers


def parse_overlay_rows(
    spans: list[dict],
    region: pymupdf.Rect,
    header_y: float,
    headers: list[tuple[str, float, float]],
) -> tuple[list[dict], list[str]]:
    """Parses table rows strictly anchored by blue part-code spans below header_y."""
    body_spans = [s for s in spans if s["y0"] >= header_y - 1.0 and s["y1"] <= region.y1 - 6.0]
    # Exclude footer white page number pills
    body_spans = [s for s in body_spans if not is_white_text(s)]

    # Identify column X boundaries from header centers
    col_defs: list[dict] = []
    qty_col_names: list[str] = []
    for name, x0, x1 in headers:
        col_defs.append({"name": name, "x0": x0, "x1": x1, "xc": (x0 + x1) / 2.0})
        if not name.startswith("__"):
            qty_col_names.append(name)

    # Compute horizontal split boundaries between adjacent columns
    no_col = next((c for c in col_defs if c["name"] == "__no__"), None)
    code_col = next((c for c in col_defs if c["name"] == "__code__"), None)
    desc_col = next((c for c in col_defs if c["name"] == "__desc__"), None)
    notes_col = next((c for c in col_defs if c["name"] == "__notes__"), None)
    qty_cols = [c for c in col_defs if not c["name"].startswith("__")]

    if not code_col or not desc_col:
        return [], qty_col_names

    # Anchor rows by blue part code spans
    blue_spans = sorted(
        [s for s in body_spans if is_blue_code(s) and is_valid_part_code(s["text"])],
        key=lambda s: (s["y0"], s["x0"]),
    )
    if not blue_spans:
        return [], qty_col_names

    # Compute Y-bands for each blue code anchor
    # In MD SUITE overlay, descEn sits slightly ABOVE/ALIGNED with code, and ES sits slightly BELOW code.
    # Midpoints between consecutive blue spans separate rows cleanly!
    y_centers = [s["yc"] for s in blue_spans]
    row_bands: list[tuple[float, float]] = []
    for i, yc in enumerate(y_centers):
        if i == 0:
            y_top = header_y - 1.0
        else:
            y_top = (y_centers[i - 1] + yc) / 2.0
        if i == len(y_centers) - 1:
            avg_step = (y_centers[-1] - y_centers[0]) / max(1, len(y_centers) - 1) if len(y_centers) > 1 else 28.0
            y_bot = min(region.y1 - 4.0, yc + max(18.0, avg_step * 0.72))
        else:
            y_bot = (yc + y_centers[i + 1]) / 2.0
        row_bands.append((y_top, y_bot))

    # Horizontal boundaries
    x_no_max = (no_col["x1"] + code_col["x0"]) / 2.0 if no_col else code_col["x0"] - 2.0
    x_desc_min = desc_col["x0"] - 6.0
    first_qty_x = qty_cols[0]["x0"] if qty_cols else (notes_col["x0"] if notes_col else region.x1)
    x_desc_max = first_qty_x - 4.0
    x_notes_min = (
        (qty_cols[-1]["x1"] + notes_col["x0"]) / 2.0
        if (notes_col and qty_cols)
        else (notes_col["x0"] - 4.0 if notes_col else region.x1)
    )

    rows: list[dict] = []
    last_fig = ""
    for i, code_sp in enumerate(blue_spans):
        y_top, y_bot = row_bands[i]
        r_spans = [s for s in body_spans if y_top <= s["yc"] < y_bot and s is not code_sp]
        r_spans.sort(key=lambda s: (round(s["y0"] / 2.5), s["x0"]))

        code = normalize_code(code_sp["text"])
        fig_no = ""
        desc_en_parts: list[str] = []
        desc_es_parts: list[str] = []
        notes_parts: list[str] = []
        qty_map: dict[str, str] = {q["name"]: "-" for q in qty_cols}

        for s in r_spans:
            t = s["text"]
            xc = s["xc"]
            x0 = s["x0"]

            # Fig No column
            if xc < x_no_max and FIG_NO_RE.match(t):
                fig_no = t
                continue

            # Description column
            if x0 >= x_desc_min and x0 < x_desc_max:
                if is_green_es_text(s):
                    if t.upper() == "ES" and s["size"] < 6.0:
                        continue
                    desc_es_parts.append(t)
                elif not is_blue_code(s):
                    desc_en_parts.append(t)
                continue

            # Notes column
            if notes_col and x0 >= x_notes_min:
                if not DASH_ONLY_RE.match(t):
                    notes_parts.append(t)
                continue

            # Qty columns (assign to closest qty column center)
            if qty_cols and x0 >= x_desc_max - 2.0 and (not notes_col or x0 < x_notes_min + 2.0):
                best_col = min(qty_cols, key=lambda c: abs(c["xc"] - xc))
                val = normalize_qty(t)
                if val != "-":
                    prev = qty_map.get(best_col["name"], "-")
                    qty_map[best_col["name"]] = val if prev == "-" else f"{prev} {val}"

        if fig_no:
            last_fig = fig_no
        else:
            fig_no = last_fig

        desc_en = " ".join(desc_en_parts).strip()
        desc_es = " ".join(desc_es_parts).strip()
        if not desc_es and desc_en:
            desc_es = desc_en
        if not desc_en and desc_es:
            desc_en = desc_es

        rows.append(
            {
                "figNo": fig_no,
                "code": code,
                "descEn": desc_en,
                "descEs": desc_es,
                "qty": qty_map,
                "lpgOnly": False,
                "notes": " ".join(notes_parts).strip(),
            }
        )

    return rows, qty_col_names


def render_clip_webp(
    page: pymupdf.Page,
    clip: pymupdf.Rect,
    out_path: Path,
    dpi: int = 155,
    max_width: int = 1200,
    quality: int = 72,
) -> tuple[int, int, str]:
    pix = page.get_pixmap(clip=clip, dpi=dpi, colorspace=pymupdf.csRGB, alpha=False)
    img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)

    # Auto-trim excess pure-white margins while preserving slight padding
    gray = img.convert("L")
    bbox = gray.point(lambda p: 0 if p > 248 else 255).getbbox()
    if bbox:
        l, t, r, b = bbox
        pad = 12
        img = img.crop(
            (
                max(0, l - pad),
                max(0, t - pad),
                min(img.width, r + pad),
                min(img.height, b + pad),
            )
        )

    if img.width > max_width:
        ratio = max_width / float(img.width)
        img = img.resize((max_width, max(1, int(img.height * ratio))), Image.Resampling.LANCZOS)

    thumb = img.convert("L").resize((16, 16), Image.Resampling.BILINEAR).tobytes()
    img_hash = hashlib.sha1(thumb).hexdigest()[:16]

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="WEBP", quality=quality, method=4)
    return img.width, img.height, img_hash


def is_plain_solid_blue_cover(img: Image.Image) -> bool:
    """Detects Bajaj dompdf text-only solid blue rectangle covers (no real bike photo)."""
    small = img.convert("RGB").resize((80, 56), Image.Resampling.BILINEAR)
    pixels = list(small.getdata())
    total = len(pixels)
    blue_px = 0
    white_px = 0
    for r, g, b in pixels:
        if r < 45 and 40 <= g <= 125 and b > 135:
            blue_px += 1
        elif r > 230 and g > 230 and b > 230:
            white_px += 1
    blue_ratio = blue_px / total
    other_ratio = (total - blue_px - white_px) / total
    # Solid blue box + white border + tiny white text -> high blue, almost no photographic detail
    return blue_ratio > 0.35 and other_ratio < 0.08


def render_cover_webp(doc: pymupdf.Document, out_path: Path) -> str | None:
    if len(doc) == 0:
        return None
    p0 = doc[0]
    w, h = p0.rect.width, p0.rect.height
    txt0 = p0.get_text("text").upper()

    # Case 1: Page 1 is already a parts spread (left diagram + right MD SUITE table, e.g. N160 nuevos colores)
    right_spans0 = get_region_spans(p0, pymupdf.Rect(w * 0.5, 0, w, h))
    _, _, _, _, r_hdrs0 = parse_overlay_header(right_spans0, pymupdf.Rect(w * 0.5, 0, w, h))
    if r_hdrs0:
        clip = pymupdf.Rect(w * 0.02, h * 0.05, w * 0.49, h * 0.95)
    # Case 2: Page 1 is a 2-page spread cover (back cover on left, front cover on right)
    elif w > h * 1.25 and ("SPARE PARTS CATALOGUE" in txt0 or "BAJAJ" in txt0):
        words = p0.get_text("words")
        right_title = any(
            wd[0] > w * 0.48 and wd[4].lower() in ("catalogue", "catalog", "parts", "spare")
            for wd in words
        )
        clip = pymupdf.Rect(w * 0.5, 0, w, h) if right_title else p0.rect
    else:
        clip = p0.rect

    pix = p0.get_pixmap(clip=clip, dpi=115, colorspace=pymupdf.csRGB, alpha=False)
    img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)

    # Skip plain solid-blue text-only dompdf covers so UI renders crisp 2R fallback card
    if is_plain_solid_blue_cover(img):
        out_path.unlink(missing_ok=True)
        return None

    # Trim outer pure-white margins gently on cropped diagram covers
    if r_hdrs0:
        gray = img.convert("L")
        bbox = gray.point(lambda p: 0 if p > 248 else 255).getbbox()
        if bbox:
            l, t, r, b = bbox
            pad = 10
            img = img.crop(
                (max(0, l - pad), max(0, t - pad), min(img.width, r + pad), min(img.height, b + pad))
            )

    if img.width > 640:
        ratio = 640.0 / img.width
        img = img.resize((640, max(1, int(img.height * ratio))), Image.Resampling.LANCZOS)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="WEBP", quality=78, method=4)
    return f"covers/{out_path.name}"


def parse_kit_list_pages(doc: pymupdf.Document, catalog_id: str) -> list[dict]:
    """Extracts Kit List entries from any page whose header mentions 'KIT LIST'."""
    kits_map: dict[str, dict] = {}
    for pg in doc:
        top_txt = pg.get_text("text", clip=pymupdf.Rect(0, 0, pg.rect.width, pg.rect.height * 0.22)).upper()
        if "KIT LIST" not in top_txt:
            continue
        w, h = pg.rect.width, pg.rect.height
        halves = [
            pymupdf.Rect(0, h * 0.12, w * 0.5, h * 0.96),
            pymupdf.Rect(w * 0.5, h * 0.12, w, h * 0.96),
        ]
        current_kit: str | None = None
        for half in halves:
            words = pg.get_text("words", clip=half)
            if not words:
                continue
            words.sort(key=lambda x: (x[1], x[0]))
            lines: list[list[tuple]] = []
            for wd in words:
                if not lines or abs(wd[1] - lines[-1][0][1]) > 3.6:
                    lines.append([wd])
                else:
                    lines[-1].append(wd)
            hw = half.width
            for row in lines:
                row.sort(key=lambda x: x[0])
                rels = [(wd[0] - half.x0) / hw for wd in row]
                toks = [wd[4] for wd in row]
                up = " ".join(toks).upper()
                if "KIT DESCRIPTION" in up or "CONSISTING" in up or "QTY/KIT" in up:
                    continue

                kit_toks = [t for t, rx in zip(toks, rels) if 0.04 <= rx < 0.28]
                kcode = ""
                for t in kit_toks:
                    cand = normalize_code(t)
                    if len(cand) in (8, 9, 10) and is_valid_part_code(cand) and not cand.isdigit():
                        kcode = cand
                        break
                    if len(cand) == 8 and cand.isdigit():
                        kcode = cand
                        break
                kit_desc = " ".join(
                    t for t, rx in zip(toks, rels) if 0.20 <= rx < 0.52 and normalize_code(t) != kcode
                ).strip()

                item_toks = [t for t, rx in zip(toks, rels) if 0.48 <= rx < 0.72]
                icode = ""
                for t in item_toks:
                    cand = normalize_code(t)
                    if len(cand) in (8, 9, 10) and is_valid_part_code(cand) and not re.match(r"^M\d+X\d+", cand):
                        icode = cand
                        break
                item_desc = " ".join(
                    t for t, rx in zip(toks, rels) if 0.64 <= rx < 0.90 and normalize_code(t) != icode
                ).strip()
                qty_raw = " ".join(t for t, rx in zip(toks, rels) if rx >= 0.89).strip()

                if kcode:
                    current_kit = kcode
                    if kcode not in kits_map:
                        kits_map[kcode] = {
                            "catalogId": catalog_id,
                            "kitCode": kcode,
                            "kitDescription": kit_desc,
                            "items": [],
                        }
                    elif kit_desc and not kits_map[kcode]["kitDescription"]:
                        kits_map[kcode]["kitDescription"] = kit_desc

                if current_kit and icode:
                    qty_clean = normalize_qty(qty_raw)
                    if qty_clean == "-":
                        qty_clean = "1"
                    kits_map[current_kit]["items"].append(
                        {"code": icode, "description": item_desc, "qty": qty_clean}
                    )
    return [k for k in kits_map.values() if k["items"]]


def extract_single_pdf(pdf_path_str: str, out_dir_str: str) -> dict[str, Any]:
    pdf_path = Path(pdf_path_str)
    out_dir = Path(out_dir_str)
    catalog_id = slugify_catalog_id(pdf_path.name)
    catalog_name, revision = prettify_catalog_name(pdf_path.name)
    family = detect_family(catalog_name)

    doc = pymupdf.open(pdf_path)
    plates_dir = out_dir / "plates" / catalog_id
    covers_dir = out_dir / "covers"
    cover_rel = render_cover_webp(doc, covers_dir / f"{catalog_id}.webp")

    plates: list[dict] = []
    parts: list[dict] = []
    plate_by_key: dict[str, dict] = {}
    img_hash_to_plate: dict[str, dict] = {}
    all_qty_cols: list[str] = []

    plate_seq = 0

    for page_idx in range(len(doc)):
        pg = doc[page_idx]
        w, h = pg.rect.width, pg.rect.height
        left_rect = pymupdf.Rect(0, 0, w * 0.5, h)
        right_rect = pymupdf.Rect(w * 0.5, 0, w, h)

        left_spans = get_region_spans(pg, left_rect)
        right_spans = get_region_spans(pg, right_rect)

        # Check if BOTH halves have MD SUITE table headers (Pattern B: Avenger 220 2016)
        l_pno, l_ten, l_tes, l_hy, l_hdrs = parse_overlay_header(left_spans, left_rect)
        r_pno, r_ten, r_tes, r_hy, r_hdrs = parse_overlay_header(right_spans, right_rect)

        is_dual_plate_spread = bool(l_hdrs) and bool(r_hdrs)
        is_left_only_plate = bool(l_hdrs) and not bool(r_hdrs)
        # In stacked 2-up booklets (e.g. Avenger 220 2016 p09), a single right-half page has its table
        # header in the lower half of the page (r_hy > 35% of page height) with diagram directly above it!
        is_right_only_stacked = bool(r_hdrs) and not bool(l_hdrs) and r_hy > (h * 0.35)

        if is_dual_plate_spread or is_left_only_plate or is_right_only_stacked:
            # Each half with a header has diagram on top (y: 0.08..0.50) and table below header_y
            half_jobs = []
            if l_hdrs:
                half_jobs.append((left_rect, left_spans, l_pno, l_ten, l_tes, l_hy, l_hdrs))
            if r_hdrs:
                half_jobs.append((right_rect, right_spans, r_pno, r_ten, r_tes, r_hy, r_hdrs))

            for hrect, hspans, pno, ten, tes, hy, hdrs in half_jobs:
                rows, qcols = parse_overlay_rows(hspans, hrect, hy, hdrs)
                if not rows:
                    continue
                for qc in qcols:
                    if qc not in all_qty_cols:
                        all_qty_cols.append(qc)

                diag_clip = pymupdf.Rect(
                    hrect.x0 + hrect.width * 0.02,
                    hrect.y0 + hrect.height * 0.085,
                    hrect.x1 - hrect.width * 0.02,
                    max(hrect.y0 + hrect.height * 0.25, hy - 18.0),
                )
                plate_key = f"{pno or f'pg{page_idx+1}'}"
                existing = plate_by_key.get(plate_key)
                if existing:
                    if (page_idx + 1) not in existing["pdfSpreadPages"]:
                        existing["pdfSpreadPages"].append(page_idx + 1)
                    plate_obj = existing
                else:
                    plate_seq += 1
                    tmp_path = plates_dir / f"plate_{plate_seq:03d}.webp"
                    iw, ih, ihash = render_clip_webp(pg, diag_clip, tmp_path)
                    if ihash in img_hash_to_plate:
                        tmp_path.unlink(missing_ok=True)
                        plate_obj = img_hash_to_plate[ihash]
                        if (page_idx + 1) not in plate_obj["pdfSpreadPages"]:
                            plate_obj["pdfSpreadPages"].append(page_idx + 1)
                    else:
                        pid = f"{catalog_id}::p{plate_seq:03d}"
                        plate_obj = {
                            "id": pid,
                            "catalogId": catalog_id,
                            "plateNo": str(pno or plate_seq),
                            "titleEn": ten or tes or f"Plate {pno or plate_seq}",
                            "titleEs": tes or ten or f"Lámina {pno or plate_seq}",
                            "imagePath": f"plates/{catalog_id}/plate_{plate_seq:03d}.webp",
                            "width": iw,
                            "height": ih,
                            "pdfSpreadPages": [page_idx + 1],
                            "qtyColumns": qcols,
                        }
                        plates.append(plate_obj)
                        plate_by_key[plate_key] = plate_obj
                        img_hash_to_plate[ihash] = plate_obj

                for r in rows:
                    parts.append(
                        {
                            "code": r["code"],
                            "catalogId": catalog_id,
                            "plateId": plate_obj["id"],
                            "figNo": r["figNo"],
                            "descEn": r["descEn"],
                            "descEs": r["descEs"],
                            "qty": r["qty"],
                            "lpgOnly": False,
                            "notes": r["notes"],
                        }
                    )
            continue

        # Pattern A & Pattern C: Right half has overlay table, left half has exploded diagram
        if not r_hdrs:
            continue

        rows, qcols = parse_overlay_rows(right_spans, right_rect, r_hy, r_hdrs)
        if not rows:
            continue
        for qc in qcols:
            if qc not in all_qty_cols:
                all_qty_cols.append(qc)

        # Diagram is on the left half of the spread (excluding header/footer margins)
        diag_clip = pymupdf.Rect(
            w * 0.015,
            h * 0.075,
            w * 0.492,
            h * 0.945,
        )

        # Group multi-page plates by (plateNo, titleEn) or perceptual diagram hash
        norm_pno = str(r_pno or "").strip()
        plate_key = f"{norm_pno}::{r_ten.lower()[:28]}" if norm_pno else f"pg{page_idx+1}"
        existing = plate_by_key.get(plate_key)

        if existing:
            if (page_idx + 1) not in existing["pdfSpreadPages"]:
                existing["pdfSpreadPages"].append(page_idx + 1)
            plate_obj = existing
        else:
            plate_seq += 1
            out_img = plates_dir / f"plate_{plate_seq:03d}.webp"
            iw, ih, ihash = render_clip_webp(pg, diag_clip, out_img)
            if ihash in img_hash_to_plate:
                out_img.unlink(missing_ok=True)
                plate_obj = img_hash_to_plate[ihash]
                if (page_idx + 1) not in plate_obj["pdfSpreadPages"]:
                    plate_obj["pdfSpreadPages"].append(page_idx + 1)
            else:
                pid = f"{catalog_id}::p{plate_seq:03d}"
                plate_obj = {
                    "id": pid,
                    "catalogId": catalog_id,
                    "plateNo": norm_pno or str(plate_seq),
                    "titleEn": r_ten or r_tes or f"Plate {norm_pno or plate_seq}",
                    "titleEs": r_tes or r_ten or f"Lámina {norm_pno or plate_seq}",
                    "imagePath": f"plates/{catalog_id}/plate_{plate_seq:03d}.webp",
                    "width": iw,
                    "height": ih,
                    "pdfSpreadPages": [page_idx + 1],
                    "qtyColumns": qcols,
                }
                plates.append(plate_obj)
                plate_by_key[plate_key] = plate_obj
                img_hash_to_plate[ihash] = plate_obj

        for r in rows:
            parts.append(
                {
                    "code": r["code"],
                    "catalogId": catalog_id,
                    "plateId": plate_obj["id"],
                    "figNo": r["figNo"],
                    "descEn": r["descEn"],
                    "descEs": r["descEs"],
                    "qty": r["qty"],
                    "lpgOnly": False,
                    "notes": r["notes"],
                }
            )

    intro_pages: list[str] = []
    intro_dir = out_dir / "intro" / catalog_id
    intro_dir.mkdir(parents=True, exist_ok=True)
    for intro_i in range(min(3, len(doc))):
        ipg = doc[intro_i]
        longest = max(ipg.rect.width, ipg.rect.height, 1.0)
        izoom = min(2.2, max(1.2, 1350.0 / longest))
        ipix = ipg.get_pixmap(matrix=pymupdf.Matrix(izoom, izoom), alpha=False)
        iimg = Image.frombytes("RGB", [ipix.width, ipix.height], ipix.samples)
        iout = intro_dir / f"p{intro_i + 1:02d}.webp"
        iimg.save(iout, format="WEBP", quality=76, method=4)
        intro_pages.append(f"intro/{catalog_id}/p{intro_i + 1:02d}.webp")

    kits = parse_kit_list_pages(doc, catalog_id)
    doc.close()

    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    catalog_meta = {
        "id": catalog_id,
        "name": catalog_name,
        "segment": "2R",
        "family": family,
        "revision": revision or undefined_str(),
        "brand": "BAJAJ",
        "plateCount": len(plates),
        "partCount": len(parts),
        "qtyColumns": all_qty_cols[:6],
        "sourceFile": pdf_path.name,
        "updatedAt": today,
    }
    if not catalog_meta["revision"]:
        del catalog_meta["revision"]
    if cover_rel:
        catalog_meta["coverPath"] = cover_rel
    if intro_pages:
        catalog_meta["introPages"] = intro_pages

    return {
        "catalog": catalog_meta,
        "plates": plates,
        "parts": parts,
        "replacements": [],
        "kits": kits,
    }


def undefined_str() -> str:
    return ""


def write_manifest(out_dir: Path) -> None:
    shards = []
    for fname, segs, label in [
        ("catalog_index.json", ["3R", "4R"], "3 y 4 Ruedas"),
        ("catalog_index_2r.json", ["2R"], "2 Ruedas"),
    ]:
        fpath = out_dir / fname
        if not fpath.exists():
            continue
        data = json.loads(fpath.read_text(encoding="utf-8"))
        shards.append(
            {
                "id": "3r_4r" if fname == "catalog_index.json" else "2r",
                "label": label,
                "segments": segs,
                "path": fname,
                "generatedAt": data.get("generatedAt", ""),
                "catalogCount": len(data.get("catalogs", [])),
                "plateCount": len(data.get("plates", [])),
                "partCount": len(data.get("parts", [])),
            }
        )
    manifest = {
        "schemaVersion": 2,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "shards": shards,
    }
    (out_dir / "catalog_manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )


def repair_known_corrupted_pypdf_assets(out_dir: Path, index_2r: dict[str, Any]) -> None:
    """
    Repairs known source-PDF image stream corruptions (pypdf stride/echo glitch in
    Avenger 150 2018 and Avenger 220 Cruise & Street 2021, plus corrupted cover JPEG in
    Avenger 220 2016) by substituting verified 1:1 clean Bajaj diagrams from sibling 2023 catalogs.
    """
    cats_by_id = {c["id"]: c for c in index_2r.get("catalogs", [])}
    plates_by_cat_no = {
        (p["catalogId"], str(p["plateNo"])): p for p in index_2r.get("plates", [])
    }

    # Verified 1:1 clean diagram mappings (target_cat, donor_cat, {target_plate_no: donor_plate_no})
    plate_repairs: list[tuple[str, str, dict[str, str]]] = [
        (
            "2r_avenger_150_street_bs_iv_2018_10_25",
            "2r_avenger_150_street_bsiv_2023_08",
            {
                str(n): str(n)
                for n in (1, 2, 4, 5, 6, 7, 9, 11, 12, 13, 16, 18, 20, 21, 23, 24, 25, 35, 38)
            },
        ),
        (
            "2r_avenger_220_cruise_street_bs_iv_2021_09_01",
            "2r_avenger_220_cruise_bsiv_2023_09",
            {
                "1": "1",
                "2": "2",
                "3": "3",
                "5": "5",
                "6": "6",
                "7": "7",
                "8": "8",
                "10": "10",
                "12": "12",
                "13": "13",
                "14": "14",
                "17": "17",
                "21": "21",
                "22": "22",
                "24": "24",
                "25": "25",
                "36": "35",
                "39": "38",
                "41": "40",
            },
        ),
    ]

    repaired_plates = 0
    for target_cid, donor_cid, mapping in plate_repairs:
        for t_no, d_no in mapping.items():
            t_pl = plates_by_cat_no.get((target_cid, t_no))
            d_pl = plates_by_cat_no.get((donor_cid, d_no))
            if not t_pl or not d_pl:
                continue
            d_file = out_dir / d_pl["imagePath"]
            t_file = out_dir / t_pl["imagePath"]
            if not d_file.exists():
                continue
            shutil.copy2(d_file, t_file)
            t_pl["width"] = d_pl["width"]
            t_pl["height"] = d_pl["height"]
            repaired_plates += 1

    # Repair the 3 corrupted Avenger cover JPEGs:
    # - Avenger 150 2018 -> clean motorcycle illustration from its own Plate 51 (Painted Parts)
    # - Avenger 220 C&S 2021 -> clean motorcycle illustration from its own Plate 54 (Cruise)
    # - Avenger 220 2016 -> remove corrupted cover so clean 2R fallback card renders
    cover_from_plate = [
        ("2r_avenger_150_street_bs_iv_2018_10_25", "51"),
        ("2r_avenger_220_cruise_street_bs_iv_2021_09_01", "54"),
    ]
    for cid, pno in cover_from_plate:
        cat = cats_by_id.get(cid)
        pl = plates_by_cat_no.get((cid, pno))
        if not cat or not pl:
            continue
        src_img_path = out_dir / pl["imagePath"]
        if not src_img_path.exists():
            continue
        im = Image.open(src_img_path).convert("RGB")
        # Crop top motorcycle area cleanly (top ~55% has the main bike photo without lower decal boxes)
        cw, ch = im.size
        bike_crop = im.crop((int(cw * 0.04), int(ch * 0.08), int(cw * 0.96), int(ch * 0.62)))
        gray = bike_crop.convert("L")
        bbox = gray.point(lambda p: 0 if p > 246 else 255).getbbox()
        if bbox:
            l, t, r, b = bbox
            pad = 14
            bike_crop = bike_crop.crop(
                (max(0, l - pad), max(0, t - pad), min(bike_crop.width, r + pad), min(bike_crop.height, b + pad))
            )
        if bike_crop.width > 640:
            ratio = 640.0 / bike_crop.width
            bike_crop = bike_crop.resize((640, max(1, int(bike_crop.height * ratio))), Image.Resampling.LANCZOS)
        cov_path = out_dir / "covers" / f"{cid}.webp"
        cov_path.parent.mkdir(parents=True, exist_ok=True)
        bike_crop.save(cov_path, format="WEBP", quality=80, method=4)
        cat["coverPath"] = f"covers/{cid}.webp"

    cat_2016 = cats_by_id.get("2r_avenger_220_2016_11_16")
    if cat_2016:
        old_cov = out_dir / "covers" / "2r_avenger_220_2016_11_16.webp"
        old_cov.unlink(missing_ok=True)
        cat_2016.pop("coverPath", None)

    if repaired_plates > 0:
        print(f"[REPAIR] Restored {repaired_plates} pypdf-corrupted Avenger diagrams from clean 2023 sibling catalogs + repaired 3 Avenger covers.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Batch extractor for 2R MD SUITE MCL PDFs")
    parser.add_argument("source", help="PDF file or directory containing 2R PDFs")
    parser.add_argument("--out", default="./public/catalog-data", help="Output catalog-data directory")
    parser.add_argument("--merge", action="store_true", help="Merge into existing catalog_index_2r.json")
    parser.add_argument("--workers", type=int, default=min(6, os.cpu_count() or 4))
    args = parser.parse_args()

    src = Path(args.source)
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    raw_pdfs = [src] if src.is_file() else sorted(src.glob("*.pdf"))
    # Deduplicate by SHA-256 (prefers clean filename without '(1)')
    raw_pdfs.sort(key=lambda p: ("(1)" in p.name, p.name))
    unique_pdfs: list[Path] = []
    seen_sha: set[str] = set()
    for p in raw_pdfs:
        sha = hashlib.sha256(p.read_bytes()).hexdigest()
        if sha in seen_sha:
            print(f"[SKIP DUPLICATE] {p.name}")
            continue
        seen_sha.add(sha)
        unique_pdfs.append(p)

    print(f"Extracting {len(unique_pdfs)} unique 2R PDFs using {args.workers} workers...")

    extracted: list[dict[str, Any]] = []
    with ProcessPoolExecutor(max_workers=args.workers) as ex:
        futs = {ex.submit(extract_single_pdf, str(p), str(out_dir)): p for p in unique_pdfs}
        for fut in as_completed(futs):
            p = futs[fut]
            res = fut.result()
            cat = res["catalog"]
            print(
                f"  [OK] {cat['id']:48s} | {cat['plateCount']:3d} plates | {cat['partCount']:5d} parts | {len(res['kits']):2d} kits | cols={cat['qtyColumns']}"
            )
            extracted.append(res)

    extracted.sort(key=lambda r: r["catalog"]["name"].lower())

    index_path = out_dir / "catalog_index_2r.json"
    if args.merge and index_path.exists():
        base = json.loads(index_path.read_text(encoding="utf-8"))
        new_ids = {r["catalog"]["id"] for r in extracted}
        catalogs = [c for c in base.get("catalogs", []) if c["id"] not in new_ids]
        plates = [pl for pl in base.get("plates", []) if pl["catalogId"] not in new_ids]
        parts = [pt for pt in base.get("parts", []) if pt["catalogId"] not in new_ids]
        replacements = [rp for rp in base.get("replacements", []) if rp["catalogId"] not in new_ids]
        kits = [k for k in base.get("kits", []) if k["catalogId"] not in new_ids]
    else:
        catalogs, plates, parts, replacements, kits = [], [], [], [], []

    for r in extracted:
        catalogs.append(r["catalog"])
        plates.extend(r["plates"])
        parts.extend(r["parts"])
        replacements.extend(r["replacements"])
        kits.extend(r["kits"])

    index_2r = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "catalogs": catalogs,
        "plates": plates,
        "parts": parts,
        "replacements": replacements,
        "kits": kits,
    }

    repair_known_corrupted_pypdf_assets(out_dir, index_2r)

    index_path.write_text(
        json.dumps(index_2r, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    write_manifest(out_dir)

    print(
        f"\nDONE! Saved {index_path} ({index_path.stat().st_size / 1024 / 1024:.2f} MB): "
        f"{len(catalogs)} catalogs, {len(plates)} plates, {len(parts)} parts, {len(kits)} kits."
    )


if __name__ == "__main__":
    main()
