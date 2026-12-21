#!/usr/bin/env python3
"""
MD Catálogos — Script de extracción de catálogos PDF (pliegos dobles)
--------------------------------------------------------------------
Pensado para ejecutarse en PC (no en el móvil) una sola vez por catálogo.
Extrae:
  1. Cuerpo de láminas (piezas con código normalizado, globo, EN/ES, PET/CNG/LPG, notas)
  2. Diagramas explosivos en WebP HD deduplicados por hash perceptual
  3. Amendment Sheet (reemplazos Old -> New, fecha, circular, pista de lámina)
  4. Kit List (kits y lista de componentes con cantidades)
  5. Opcional: --merge-index para actualizar catalog_index.json global

Requisitos:
    pip install pymupdf pillow

Ejemplo de uso:
    python extract_catalog.py SPC_RE_4S_Torito_2020_MD_SUITE_ES.pdf \
        --segment 3R \
        --id re_4s_torito_2020 \
        --name "RE 4S Torito (2020)" \
        --out ./public/catalog-data \
        --merge-index
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path

try:
    import fitz  # PyMuPDF
except ImportError as exc:
    raise SystemExit("Falta PyMuPDF. Instala con: pip install pymupdf pillow") from exc

try:
    from PIL import Image
except ImportError as exc:
    raise SystemExit("Falta Pillow. Instala con: pip install pymupdf pillow") from exc


PART_CODE_RE = re.compile(r"^[A-Z0-9]{2,6}\s*[A-Z0-9]{4,8}$")
FIG_NO_RE = re.compile(r"^\d{1,3}[a-zA-Z]?$")
PLATE_HEADER_RE = re.compile(r"L[ÁA]MINA\s+(\d+[a-zA-Z]?)\s*[-–:]\s*(.+)", re.IGNORECASE)
PLATE_EN_RE = re.compile(r"PLATE\s*(?:NO\.?\s*)?:?\s*(\d+[a-zA-Z]?)\s*:?\s*(.*)", re.IGNORECASE)

DASH_ONLY_RE = re.compile(r"^[\-\–\—\s\.]+$")


def normalize_code(raw: str) -> str:
    """Normaliza códigos de pieza eliminando espacios, guiones y pasando a mayúsculas."""
    return re.sub(r"[^A-Z0-9]", "", (raw or "").strip().upper())


def is_valid_part_code(raw: str) -> bool:
    code = normalize_code(raw)
    if len(code) < 6 or len(code) > 12:
        return False
    if not re.match(r"^[A-Z0-9]{6,12}$", code):
        return False
    # Evitar encabezados o palabras sin suficientes dígitos
    return len(re.findall(r"\d", code)) >= 4


def normalize_qty(q: str) -> str:
    val = (q or "").strip()
    if val in ("", "-", "--", "–", "—"):
        return "-"
    return val


def crop_half_rect(page_rect: fitz.Rect, side: str) -> fitz.Rect:
    """Devuelve el rectángulo de la mitad izquierda o derecha de un pliego horizontal."""
    mid_x = page_rect.x0 + page_rect.width / 2.0
    if side == "left":
        return fitz.Rect(page_rect.x0, page_rect.y0, mid_x, page_rect.y1)
    return fitz.Rect(mid_x, page_rect.y0, page_rect.x1, page_rect.y1)


def render_diagram_webp(
    page: fitz.Page,
    half_rect: fitz.Rect,
    out_path: Path,
    top_ratio: float = 0.083,
    bottom_ratio: float = 0.498,
    dpi: int = 180,
    max_width: int = 1280,
    quality: int = 78,
) -> tuple[int, int, str]:
    """
    Recorta la zona superior del diagrama explosivo dentro de una mitad del pliego,
    lo guarda como WebP HD y devuelve (width, height, sha1_corto) para deduplicar.
    """
    pad_x = half_rect.width * 0.025
    clip = fitz.Rect(
        half_rect.x0 + pad_x,
        half_rect.y0 + half_rect.height * top_ratio,
        half_rect.x1 - pad_x,
        half_rect.y0 + half_rect.height * bottom_ratio,
    )
    pix = page.get_pixmap(clip=clip, dpi=dpi, colorspace=fitz.csRGB, alpha=False)
    img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)

    if img.width > max_width:
        ratio = max_width / float(img.width)
        img = img.resize((max_width, int(img.height * ratio)), Image.Resampling.LANCZOS)

    thumb = img.convert("L").resize((16, 16), Image.Resampling.BILINEAR).tobytes()
    img_hash = hashlib.sha1(thumb).hexdigest()[:16]

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="WEBP", quality=quality, method=5)
    return img.width, img.height, img_hash


def extract_half_text_lines(page: fitz.Page, half_rect: fitz.Rect) -> list[str]:
    text = page.get_text("text", clip=half_rect, sort=True)
    return [line.strip() for line in text.splitlines() if line.strip()]


def detect_plate_heading(lines: list[str]) -> tuple[str | None, str]:
    for line in lines[:12]:
        m = PLATE_HEADER_RE.search(line)
        if m:
            title = re.sub(r"\s*Rojo\s*=\s*GLP.*$", "", m.group(2), flags=re.IGNORECASE).strip(" :-")
            return m.group(1), title
        m2 = PLATE_EN_RE.search(line)
        if m2:
            title = re.sub(r"PETROL\s*,\s*CNG.*$", "", m2.group(2), flags=re.IGNORECASE).strip(" :-")
            return m2.group(1), title
    return None, ""


def classify_half_page(lines: list[str]) -> str:
    joined = " ".join(lines[:10]).upper()
    if "AMENDMENT SHEET" in joined:
        return "AMENDMENT"
    if "KIT LIST" in joined:
        return "KIT"
    if "PART INDEX" in joined:
        return "INDEX"
    if "PICTORIAL INDEX" in joined or "ÍNDICE ILUSTRADO" in joined or "INDICE ILUSTRADO" in joined:
        return "PICTORIAL"
    if "INSTRUCTIONS FOR USING" in joined or "ÍNDICE GENERAL" in joined or "INDICE GENERAL" in joined:
        return "TOC"
    if "LÁMINA" in joined or "LAMINA" in joined or ("PART NO" in joined and "DESCRIPTION" in joined) or "QTY/VEH" in joined:
        return "PLATE"
    return "OTHER"


def group_words_by_row(page: fitz.Page, clip: fitz.Rect, y_tol: float = 3.5) -> list[list[tuple]]:
    words = page.get_text("words", clip=clip)
    if not words:
        return []
    words.sort(key=lambda w: (w[1], w[0]))
    grouped: list[list[tuple]] = []
    for w in words:
        if not grouped or abs(w[1] - grouped[-1][0][1]) > y_tol:
            grouped.append([w])
        else:
            grouped[-1].append(w)
    for row in grouped:
        row.sort(key=lambda w: w[0])
    return grouped


def parse_plate_table_rows(page: fitz.Page, half_rect: fitz.Rect, bottom_start_ratio: float = 0.51) -> list[dict]:
    table_clip = fitz.Rect(
        half_rect.x0,
        half_rect.y0 + half_rect.height * bottom_start_ratio,
        half_rect.x1,
        half_rect.y1 * 0.97,
    )
    grouped = group_words_by_row(page, table_clip, y_tol=3.6)
    rows: list[dict] = []
    current_fig = ""
    half_w = half_rect.width

    for line_words in grouped:
        line_text = " ".join(w[4] for w in line_words)
        up = line_text.upper()
        if "NO. PARTE" in up or "DESCRIPTION" in up or "QTY/VEH" in up or up.startswith("PET "):
            continue

        rel_cols = [(w[0] - half_rect.x0) / half_w for w in line_words]
        tokens = [w[4] for w in line_words]

        fig_tokens = [t for t, rx in zip(tokens, rel_cols) if rx < 0.105 and FIG_NO_RE.match(t)]
        code_tokens = [t for t, rx in zip(tokens, rel_cols) if 0.095 <= rx < 0.23]

        if fig_tokens:
            current_fig = fig_tokens[0]

        candidate_code = normalize_code("".join(code_tokens))
        if candidate_code and is_valid_part_code(candidate_code):
            desc_tokens = [t for t, rx in zip(tokens, rel_cols) if 0.21 <= rx < 0.61 and t != "ES"]
            pet = normalize_qty(next((t for t, rx in zip(tokens, rel_cols) if 0.60 <= rx < 0.66), ""))
            cng = normalize_qty(next((t for t, rx in zip(tokens, rel_cols) if 0.65 <= rx < 0.71), ""))
            lpg = normalize_qty(next((t for t, rx in zip(tokens, rel_cols) if 0.70 <= rx < 0.76), ""))
            notes_tokens = [t for t, rx in zip(tokens, rel_cols) if rx >= 0.75]
            rows.append(
                {
                    "figNo": current_fig,
                    "code": candidate_code,
                    "descEn": " ".join(desc_tokens).strip(),
                    "descEs": "",
                    "qty": {"pet": pet, "cng": cng, "lpg": lpg},
                    "lpgOnly": pet == "-" and cng == "-" and lpg != "-",
                    "notes": " ".join(notes_tokens).strip(),
                }
            )
        elif rows:
            desc_extra = [t for t, rx in zip(tokens, rel_cols) if 0.21 <= rx < 0.61 and t != "ES"]
            if desc_extra and not DASH_ONLY_RE.match(" ".join(desc_extra)):
                prev = rows[-1]["descEs"]
                rows[-1]["descEs"] = (f"{prev} " if prev else "") + " ".join(desc_extra).strip()

    return rows


def parse_amendment_rows(page: fitz.Page, half_rect: fitz.Rect, catalog_id: str) -> list[dict]:
    """Extrae filas de Amendment Sheet (Old part no. -> New part no., descripción, fecha, circular)."""
    clip = fitz.Rect(
        half_rect.x0,
        half_rect.y0 + half_rect.height * 0.115,
        half_rect.x1,
        half_rect.y1 * 0.97,
    )
    grouped = group_words_by_row(page, clip, y_tol=4.0)
    half_w = half_rect.width
    out: list[dict] = []

    for line_words in grouped:
        rel_cols = [(w[0] - half_rect.x0) / half_w for w in line_words]
        tokens = [w[4] for w in line_words]

        pg_txt = " ".join(t for t, rx in zip(tokens, rel_cols) if rx < 0.095).strip()
        fig_txt = " ".join(t for t, rx in zip(tokens, rel_cols) if 0.095 <= rx < 0.15).strip()
        old_raw = " ".join(t for t, rx in zip(tokens, rel_cols) if 0.145 <= rx < 0.248).strip()
        new_raw = " ".join(t for t, rx in zip(tokens, rel_cols) if 0.242 <= rx < 0.345).strip()
        desc = " ".join(t for t, rx in zip(tokens, rel_cols) if 0.34 <= rx < 0.54).strip()
        date_txt = " ".join(t for t, rx in zip(tokens, rel_cols) if 0.53 <= rx < 0.63).strip()
        remarks = " ".join(t for t, rx in zip(tokens, rel_cols) if rx >= 0.62).strip()

        old_code = normalize_code(old_raw) if old_raw and not DASH_ONLY_RE.match(old_raw) else ""
        new_code = normalize_code(new_raw) if new_raw and not DASH_ONLY_RE.match(new_raw) else ""
        if old_code and not is_valid_part_code(old_code):
            old_code = ""
        if new_code and not is_valid_part_code(new_code):
            new_code = ""

        if old_code or new_code:
            hint = f"Page {pg_txt}" + (f" / Fig {fig_txt}" if fig_txt else "") if pg_txt else ""
            out.append(
                {
                    "catalogId": catalog_id,
                    "oldCode": old_code,
                    "newCode": new_code,
                    "description": desc,
                    "date": date_txt,
                    "remarks": remarks,
                    "plateHint": hint,
                }
            )
    return out


def parse_kit_rows(
    page: fitz.Page,
    half_rect: fitz.Rect,
    catalog_id: str,
    current_kit: dict | None,
) -> tuple[list[dict], dict | None]:
    """Extrae kits y sus componentes desde las páginas de Kit List."""
    clip = fitz.Rect(
        half_rect.x0,
        half_rect.y0 + half_rect.height * 0.13,
        half_rect.x1,
        half_rect.y1 * 0.97,
    )
    grouped = group_words_by_row(page, clip, y_tol=3.8)
    half_w = half_rect.width
    kits: list[dict] = []

    for line_words in grouped:
        rel_cols = [(w[0] - half_rect.x0) / half_w for w in line_words]
        tokens = [w[4] for w in line_words]

        kit_code_raw = " ".join(t for t, rx in zip(tokens, rel_cols) if 0.08 <= rx < 0.19).strip()
        kit_desc = " ".join(t for t, rx in zip(tokens, rel_cols) if 0.18 <= rx < 0.48).strip()
        item_code_raw = " ".join(t for t, rx in zip(tokens, rel_cols) if 0.47 <= rx < 0.58).strip()
        item_desc = " ".join(t for t, rx in zip(tokens, rel_cols) if 0.57 <= rx < 0.87).strip()
        qty = " ".join(t for t, rx in zip(tokens, rel_cols) if rx >= 0.86).strip()

        kc = normalize_code(kit_code_raw)
        if kc and is_valid_part_code(kc):
            current_kit = {
                "catalogId": catalog_id,
                "kitCode": kc,
                "kitDescription": kit_desc,
                "items": [],
            }
            kits.append(current_kit)
        elif current_kit and kit_desc and not kc:
            current_kit["kitDescription"] = f"{current_kit['kitDescription']} {kit_desc}".strip()

        ic = normalize_code(item_code_raw)
        if current_kit and ic and is_valid_part_code(ic):
            current_kit["items"].append(
                {
                    "code": ic,
                    "description": item_desc,
                    "qty": qty or "1",
                }
            )
    return kits, current_kit


def deduplicate_kits(kits: list[dict]) -> list[dict]:
    by_code: dict[str, dict] = {}
    for kit in kits:
        kc = kit["kitCode"]
        prev = by_code.get(kc)
        if prev is None or len(kit["items"]) > len(prev["items"]):
            by_code[kc] = kit
    return list(by_code.values())


def merge_into_master_index(master_path: Path, cat_data: dict) -> None:
    """Agrega o actualiza un catálogo dentro de catalog_index.json global."""
    new_cat_ids = {c["id"] for c in cat_data["catalogs"]}
    if master_path.exists():
        existing = json.loads(master_path.read_text(encoding="utf-8"))
    else:
        existing = {
            "schemaVersion": 1,
            "generatedAt": cat_data["generatedAt"],
            "catalogs": [],
            "plates": [],
            "parts": [],
            "replacements": [],
            "kits": [],
        }

    for key in ("catalogs", "plates", "parts", "replacements", "kits"):
        id_field = "id" if key == "catalogs" else "catalogId"
        kept = [item for item in existing.get(key, []) if item.get(id_field) not in new_cat_ids]
        existing[key] = kept + cat_data.get(key, [])

    existing["schemaVersion"] = 1
    existing["generatedAt"] = datetime.now(timezone.utc).isoformat()
    master_path.write_text(json.dumps(existing, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def extract_catalog(
    pdf_path: Path,
    catalog_id: str,
    name: str,
    segment: str,
    out_dir: Path,
    merge_index: bool = False,
) -> dict:
    doc = fitz.open(pdf_path)
    plates_dir = out_dir / "plates" / catalog_id
    plates_dir.mkdir(parents=True, exist_ok=True)

    plates: list[dict] = []
    parts: list[dict] = []
    replacements: list[dict] = []
    raw_kits: list[dict] = []
    current_kit: dict | None = None
    seen_hashes: dict[str, dict] = {}
    plate_seq = 0
    active_plate_id = ""
    active_plate_no = ""

    for page_idx in range(len(doc)):
        page = doc[page_idx]
        rect = page.rect
        sides = ["left", "right"] if rect.width > rect.height * 1.15 else ["full"]

        for side in sides:
            half_rect = rect if side == "full" else crop_half_rect(rect, side)
            lines = extract_half_text_lines(page, half_rect)
            if not lines:
                continue

            kind = classify_half_page(lines)
            if kind == "AMENDMENT":
                replacements.extend(parse_amendment_rows(page, half_rect, catalog_id))
                continue
            if kind == "KIT":
                found_kits, current_kit = parse_kit_rows(page, half_rect, catalog_id, current_kit)
                raw_kits.extend(found_kits)
                continue
            if kind != "PLATE":
                continue

            table_rows = parse_plate_table_rows(page, half_rect)
            if not table_rows:
                continue

            plate_no, title = detect_plate_heading(lines)
            first_fig = table_rows[0]["figNo"]

            # Si es continuación directa de la misma lámina, reutilizarla sin duplicar WebP
            if (
                active_plate_id
                and plate_no
                and plate_no.lower() == active_plate_no.lower()
                and first_fig not in ("0", "1", "1a", "1A")
            ):
                plate_info = next(p for p in plates if p["id"] == active_plate_id)
                if (page_idx + 1) not in plate_info["pdfSpreadPages"]:
                    plate_info["pdfSpreadPages"].append(page_idx + 1)
            else:
                tmp_img = plates_dir / f"_tmp_{page_idx}_{side}.webp"
                w, h, img_hash = render_diagram_webp(page, half_rect, tmp_img)
                if img_hash in seen_hashes:
                    tmp_img.unlink(missing_ok=True)
                    plate_info = seen_hashes[img_hash]
                    if (page_idx + 1) not in plate_info["pdfSpreadPages"]:
                        plate_info["pdfSpreadPages"].append(page_idx + 1)
                    active_plate_id = plate_info["id"]
                    active_plate_no = plate_info["plateNo"]
                else:
                    plate_seq += 1
                    filename = f"plate_{plate_seq:03d}.webp"
                    tmp_img.replace(plates_dir / filename)
                    active_plate_no = plate_no or str(plate_seq)
                    active_plate_id = f"{catalog_id}::p{plate_seq:03d}"
                    plate_info = {
                        "id": active_plate_id,
                        "catalogId": catalog_id,
                        "plateNo": active_plate_no,
                        "titleEn": title or f"Plate {active_plate_no}",
                        "titleEs": title or f"Lámina {active_plate_no}",
                        "imagePath": f"plates/{catalog_id}/{filename}",
                        "width": w,
                        "height": h,
                        "pdfSpreadPages": [page_idx + 1],
                    }
                    plates.append(plate_info)
                    seen_hashes[img_hash] = plate_info

            for r in table_rows:
                parts.append(
                    {
                        "code": r["code"],
                        "catalogId": catalog_id,
                        "plateId": active_plate_id,
                        "figNo": r["figNo"],
                        "descEn": r["descEn"],
                        "descEs": r["descEs"],
                        "qty": r["qty"],
                        "lpgOnly": r["lpgOnly"],
                        "notes": r["notes"],
                    }
                )

    kits = deduplicate_kits(raw_kits)

    # Conteo GLP por lámina
    lpg_by_plate: dict[str, int] = {}
    for pt in parts:
        if pt.get("lpgOnly"):
            lpg_by_plate[pt["plateId"]] = lpg_by_plate.get(pt["plateId"], 0) + 1
    for pl in plates:
        cnt = lpg_by_plate.get(pl["id"], 0)
        if cnt:
            pl["lpgRedCount"] = cnt

    now_iso = datetime.now(timezone.utc).isoformat()
    result = {
        "schemaVersion": 1,
        "generatedAt": now_iso,
        "catalogs": [
            {
                "id": catalog_id,
                "name": name,
                "segment": segment,
                "brand": "BAJAJ",
                "plateCount": len(plates),
                "partCount": len(parts),
                "sourceFile": pdf_path.name,
                "updatedAt": now_iso[:10],
            }
        ],
        "plates": plates,
        "parts": parts,
        "replacements": replacements,
        "kits": kits,
    }

    out_dir.mkdir(parents=True, exist_ok=True)
    json_path = out_dir / f"{catalog_id}.json"
    json_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")

    if merge_index:
        merge_into_master_index(out_dir / "catalog_index.json", result)

    print(
        f"Listo: {len(plates)} láminas únicas WebP, {len(parts)} piezas, "
        f"{len(replacements)} reemplazos (Amendment Sheet), {len(kits)} kits (Kit List)."
    )
    print(f"JSON generado en: {json_path}")
    print(f"Diagramas en:     {plates_dir}")
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description="Extractor completo de catálogos PDF para MD Catálogos")
    parser.add_argument("pdf", type=Path, help="Ruta al archivo PDF")
    parser.add_argument("--id", required=True, help="ID único del catálogo (ej. re_4s_torito_2020)")
    parser.add_argument("--name", required=True, help="Nombre visible del catálogo")
    parser.add_argument("--segment", required=True, choices=["2R", "3R", "4R"], help="Segmento de vehículo")
    parser.add_argument("--out", type=Path, default=Path("./public/catalog-data"), help="Carpeta de salida")
    parser.add_argument(
        "--merge-index",
        action="store_true",
        help="Actualiza/agrega este catálogo en catalog_index.json dentro de --out",
    )
    args = parser.parse_args()

    extract_catalog(args.pdf, args.id, args.name, args.segment, args.out, args.merge_index)


if __name__ == "__main__":
    main()
