from __future__ import annotations

import argparse
import json
import re
import sys
import tempfile
import unicodedata
from pathlib import Path

from docling.datamodel.base_models import InputFormat
from docling.datamodel.pipeline_options import PdfPipelineOptions
from docling.document_converter import DocumentConverter, PdfFormatOption
from docling_core.types.doc import ImageRefMode


UNSAFE_FILENAME = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
# Checking each page of a PDF (survey_pages, page_problem). Chinese characters, and CJK
# punctuation and full-width forms, which never have spaces between them in Chinese text.
HAN = "\u3400-\u4dbf\u4e00-\u9fff"
CJK = HAN + "\u3000-\u303f\uff00-\uffef"
# An ASCII symbol between two Chinese characters ("以 ! 名", "图 $ 自我"): what a broken text
# layer (common in CNKI PDFs) turns Chinese punctuation and digits into. Real Chinese text uses
# full-width punctuation there. Per 1000 Chinese characters: broken pages score 10 to 300, good
# ones under 3. Quotes and slashes are left out: Chinese text has them there too ("竞争中"胜出"",
# Docling writes “” as "), so they only count against the PDF's own text (QUOTE_GARBLE).
CJK_GARBLE = re.compile(r"(?<=[%s])\s*[!#$%%&*+<=>@^_`~]\s*(?=[%s])" % (HAN, HAN))
QUOTE_GARBLE = re.compile(r"(?<=[%s])\s*[\"'/]\s*(?=[%s])" % (HAN, HAN))
CURLY_QUOTES = str.maketrans({"\u201c": '"', "\u201d": '"', "\u201e": '"', "\u2018": "'", "\u2019": "'"})
CJK_SPACE = re.compile(r"(?<=[%s])[ \t]+(?=[%s])" % (CJK, CJK))
GARBLED_CJK = 5.0
MIN_HAN = 50
# Characters a PDF font can't map to text (U+FFFD, private use): past this share, the text is junk.
UNMAPPED_SHARE = 0.10
# A scanned page: hardly any text (a cover line, a watermark) on an image covering most of it.
SCAN_MAX_CHARACTERS = 200
SCAN_MIN_COVERAGE = 0.8
# Docling's text of a page is lost when it has less than this share of the PDF's own text, on a
# page with at least LOST_MIN_CHARACTERS (a page of text has about 3000; a page that is mostly a
# figure has fewer, and Docling rightly leaves out the words inside figures).
LOST_SHARE = 0.3
LOST_MIN_CHARACTERS = 800
# Characters Docling misreads where pypdfium2 reads them right: digits as Greek-block characters
# (0-7 as U+0376-U+037D, 9 as U+037F) in Springer Nature PDFs ("ͷͼͶ adolescents" for "160"), and
# ligatures as their glyph names ("signi /uniFB01 cant"). Past this many more than the PDF's own text
# has, the page is read again with pypdfium2.
MISREAD = re.compile("[\u0376-\u037d\u037f]|/uni[0-9A-Fa-f]{4}")
MISREAD_MIN = 1
DISPLAY_FORMULA = re.compile(r"\$\$(.+?)\$\$", re.S)
UNDECODED_FORMULA = "<!-- formula-not-decoded -->"
# Docling's formula model (CodeFormulaV2) may write up to 8192 tokens for each formula, on the CPU,
# and it reads formulas five at a time, so a batch takes as long as its longest one. A formula it
# can't read (a figure or table taken for one) sets it repeating itself up to that limit: tens of
# minutes for one paper, with nothing to show for it. A real formula takes far fewer tokens.
FORMULA_MAX_TOKENS = 512


def emit(event_type: str, **values) -> None:
    print(json.dumps({"type": event_type, **values}, ensure_ascii=False), flush=True)


def limit_formula_model() -> None:
    """Caps Docling's formula model at FORMULA_MAX_TOKENS a formula: one it didn't finish within
    that comes out empty, which Docling writes as a formula not decoded. Also reports progress
    while formulas are read, the slowest step."""
    try:
        from docling.models.stages.code_formula.code_formula_model import CodeFormulaModel
    except ImportError:
        return
    if getattr(CodeFormulaModel, "_rca_limited", False):
        return
    CodeFormulaModel._rca_limited = True
    original_init = CodeFormulaModel.__init__
    original_call = CodeFormulaModel.__call__
    count = {"read": 0}

    def __init__(self, *args, **kwargs):
        original_init(self, *args, **kwargs)
        model = getattr(self, "_model", None)
        if model is None:
            return
        generate = model.generate
        ends = model.generation_config.eos_token_id
        ends = set(ends if isinstance(ends, (list, tuple)) else [ends]) - {None}
        if not ends:
            return
        end = min(ends)

        def limited_generate(*args, **kwargs):
            prompt = kwargs["input_ids"].shape[1]
            kwargs["max_new_tokens"] = min(kwargs.get("max_new_tokens") or FORMULA_MAX_TOKENS, FORMULA_MAX_TOKENS)
            ids = generate(*args, **kwargs)
            for row in range(ids.shape[0]):
                if not any(token in ends for token in ids[row, prompt:].tolist()):
                    ids[row, prompt:] = end
            return ids

        model.generate = limited_generate

    def __call__(self, doc, element_batch):
        batch = list(element_batch)
        if self.enabled and batch:
            first = count["read"] + 1
            count["read"] += len(batch)
            emit("progress", message=f"Reading formulas {first}-{count['read']}")
        yield from original_call(self, doc, batch)

    CodeFormulaModel.__init__ = __init__
    CodeFormulaModel.__call__ = __call__


def available_path(directory: Path, stem: str) -> Path:
    safe_stem = UNSAFE_FILENAME.sub("", stem).strip().strip(".") or "document"
    candidate = directory / f"{safe_stem}.md"
    counter = 2
    while candidate.exists():
        candidate = directory / f"{safe_stem} {counter}.md"
        counter += 1
    return candidate


def convert_pdf(converter: DocumentConverter, input_path: Path, page_range: tuple = None):
    """Docling's PDF parser can't find a page's size when the page inherits its MediaBox from the
    page tree, as the PDF format allows ("could not find the page-dimensions"). Such a PDF is
    converted from a copy with each page's box written on the page itself."""
    pages = {"page_range": page_range} if page_range else {}
    try:
        return converter.convert(str(input_path), **pages)
    except Exception as error:
        if "page-dimensions" not in str(error):
            raise
    import pypdfium2

    emit("progress", message="Repairing the PDF's page sizes")
    pdf = pypdfium2.PdfDocument(str(input_path))
    with tempfile.TemporaryDirectory(prefix="rca-") as directory:
        repaired = Path(directory) / input_path.name
        try:
            for page in pdf:
                page.set_mediabox(*page.get_mediabox())
            pdf.save(str(repaired))
        finally:
            pdf.close()
        return converter.convert(str(repaired), **pages)


def ocr_options():
    try:
        import ocrmac  # noqa: F401  (macOS Vision: good Chinese and English)
        from docling.datamodel.pipeline_options import OcrMacOptions

        return OcrMacOptions(force_full_page_ocr=True, lang=["zh-Hans", "en-US"])
    except ImportError:
        from docling.datamodel.pipeline_options import OcrAutoOptions

        return OcrAutoOptions(force_full_page_ocr=True)


def convert(
    input_path: Path,
    output_directory: Path,
    extract_images: bool = False,
    recognize_formulas: bool = False,
) -> Path:
    if not input_path.is_file() or input_path.suffix.lower() != ".pdf":
        raise ValueError("The input is not a PDF file.")

    output_directory.mkdir(parents=True, exist_ok=True)
    emit("progress", message="Analysing the document")

    output_path = available_path(output_directory, input_path.stem)
    if extract_images or recognize_formulas:
        pipeline_options = PdfPipelineOptions()
        if extract_images:
            pipeline_options.images_scale = 2.0
            pipeline_options.generate_picture_images = True
        pipeline_options.do_formula_enrichment = recognize_formulas
        converter = DocumentConverter(
            format_options={
                InputFormat.PDF: PdfFormatOption(pipeline_options=pipeline_options)
            }
        )
    else:
        converter = DocumentConverter()

    result = convert_pdf(converter, input_path)

    if extract_images:
        assets_directory_name = Path(f"{output_path.stem}_assets")
        result.document.save_as_markdown(
            output_path,
            artifacts_dir=assets_directory_name,
            image_mode=ImageRefMode.REFERENCED,
        )
    else:
        output_path.write_text(result.document.export_to_markdown(), encoding="utf-8")
    output_path.write_text(tidy_formulas(output_path.read_text(encoding="utf-8")), encoding="utf-8")

    return output_path.resolve()


# --- reference full text ---------------------------------------------------------------------


def balance_braces(latex: str) -> tuple[str, bool]:
    """Repairs unbalanced braces → (latex, was it balanced). Stray closing braces are dropped and
    open ones closed: before the next & or \\\\ (alignment only works outside braces; a formula
    in an environment is left to it), otherwise at the end."""
    tokens = re.findall(r"\\\\|\\.|.", latex, re.S)
    depth = 0
    for token in tokens:
        depth += token == "{"
        depth -= token == "}" and depth > 0
    if depth == 0 and latex.count("{") - latex.count("\\{") == latex.count("}") - latex.count("\\}"):
        return latex, True
    close_at_alignment = "\\begin{" not in latex
    kept = []
    depth = 0
    for token in tokens:
        if token == "{":
            depth += 1
        elif token == "}":
            if depth == 0:
                continue
            depth -= 1
        elif close_at_alignment and depth > 0 and token in ("&", "\\\\"):
            kept.append("}" * depth)
            depth = 0
        kept.append(token)
    kept.append("}" * depth)
    return "".join(kept), False


def tidy_formulas(markdown: str) -> str:
    """Makes Docling's formulas render in Obsidian and marks the ones it didn't convert."""

    def wrap(match: re.Match) -> str:
        body, balanced = balance_braces(match.group(1).strip())
        # Docling writes multi-line formulas with & and \\ but no environment; MathJax needs one.
        aligned = re.search(r"(?<!\\)&", body) or "\\\\" in body
        if aligned and "\\begin{" not in body:
            body = f"\\begin{{aligned}}{body}\\end{{aligned}}"
        # Unbalanced braces mean the recognition went wrong somewhere: it renders, but say so.
        note = "" if balanced else "\n\n*[formula recognized with errors: check the PDF]*"
        return f"$${body}$${note}"

    markdown = DISPLAY_FORMULA.sub(wrap, markdown)
    return markdown.replace(UNDECODED_FORMULA, "*[formula not converted]*")


def normalize_text(text: str) -> str:
    # Kangxi radicals and CJK radical supplements ("⼤", "⼼") that some PDFs use in place of the
    # ordinary characters ("大", "心").
    text = "".join(
        unicodedata.normalize("NFKC", char) if 0x2E80 <= ord(char) <= 0x2FDF else char for char in text
    )
    # Line breaks and some text readers leave spaces between Chinese characters ("社 会 阶 层").
    text = CJK_SPACE.sub("", text)
    # Docling's Markdown writes "&" as "&amp;"; Markdown needs no escaping there ("Sagiv & Schwartz").
    return text.replace("&amp;", "&")


def text_quality(text: str) -> dict:
    """Counts for judging a page's text: characters (no spaces), Chinese characters, symbols
    (and, apart, quotes and slashes) between Chinese characters per 1000 of them, and the share of
    unmappable characters. Tables
    and formulas are left out: their symbols are not garbling (all_characters counts them)."""
    all_characters = len(re.sub(r"\s+|<!--.*?-->|[|-]{3,}", "", text))
    text = re.sub(r"\$\$.+?\$\$", " ", text, flags=re.S)
    text = re.sub(r"^\s*\|.*$", "", text, flags=re.M)
    text = re.sub(r"<!--.*?-->", "", text).translate(CURLY_QUOTES)
    characters = re.sub(r"\s+", "", text)
    han = len(re.findall("[%s]" % HAN, characters))
    unmapped = sum(1 for char in characters if char == "�" or 0xE000 <= ord(char) <= 0xF8FF)
    return {
        "misread": len(MISREAD.findall(characters)),
        "characters": len(characters),
        "all_characters": all_characters,
        "han": han,
        "cjk_garble": 1000 * len(CJK_GARBLE.findall(text)) / max(1, han),
        "quote_garble": 1000 * len(QUOTE_GARBLE.findall(text)) / max(1, han),
        "unmapped": unmapped / max(1, len(characters)),
    }


def is_garbled(quality: dict) -> bool:
    return (quality["han"] >= MIN_HAN and quality["cjk_garble"] > GARBLED_CJK) or (
        quality["characters"] >= 100 and quality["unmapped"] > UNMAPPED_SHARE
    )


def survey_pages(input_path: Path):
    """The PDF's own text layer, page by page (fast: no models) → [{page, characters, scan,
    garbled}], or None when the PDF can't be read this way."""
    try:
        import pypdfium2
        import pypdfium2.raw as pdfium_c
    except ImportError:
        return None
    try:
        pdf = pypdfium2.PdfDocument(str(input_path))
    except Exception:
        return None
    pages = []
    try:
        for index in range(len(pdf)):
            page = pdf[index]
            width, height = page.get_size()
            text = page.get_textpage().get_text_range()
            coverage = 0.0
            for image in page.get_objects(filter=[pdfium_c.FPDF_PAGEOBJ_IMAGE], max_depth=3):
                left, bottom, right, top = image.get_bounds()
                coverage = max(coverage, max(0.0, right - left) * max(0.0, top - bottom) / max(1.0, width * height))
            quality = text_quality(normalize_text(text))
            pages.append({
                "page": index + 1,
                "characters": quality["all_characters"],
                "han": quality["han"],
                "quote_garble": quality["quote_garble"],
                "misread": quality["misread"],
                "scan": quality["all_characters"] < SCAN_MAX_CHARACTERS and coverage >= SCAN_MIN_COVERAGE,
                "garbled": is_garbled(quality),
            })
    except Exception:
        return None
    finally:
        pdf.close()
    return pages


def page_problem(text: str, survey: dict) -> bool:
    """Whether Docling's text of a page is garbled (with far more quotes or slashes between Chinese
    characters, or misread digits and ligatures, than the PDF's own text has), or lost
    much of the text the PDF has."""
    quality = text_quality(text)
    if is_garbled(quality):
        return True
    if not survey:
        return False
    quotes = quality["han"] >= MIN_HAN and quality["quote_garble"] > max(2 * survey["quote_garble"], survey["quote_garble"] + GARBLED_CJK)
    misread = quality["misread"] >= survey.get("misread", 0) + MISREAD_MIN
    return quotes or misread or (survey["characters"] >= LOST_MIN_CHARACTERS and quality["all_characters"] < LOST_SHARE * survey["characters"])


def ocr_failed(text: str, survey: dict) -> bool:
    """Whether a page read with OCR still came out unusable: garbled, or nothing from a scan."""
    quality = text_quality(text)
    return is_garbled(quality) or (bool(survey) and survey["scan"] and quality["characters"] < 20)


_converters = {}


def pdf_converter(ocr: bool, formulas: bool, pdfium: bool) -> DocumentConverter:
    """Docling for PDFs, kept for reuse. ocr: read the pages from their images (Docling's OCR of
    pictures is off otherwise: in a paper it only adds the words in figures). pdfium: read the
    text layer with pypdfium2 instead of Docling's own reader, which garbles some Chinese PDFs."""
    key = (ocr, formulas, pdfium)
    if key not in _converters:
        pipeline_options = PdfPipelineOptions()
        pipeline_options.do_ocr = ocr
        if ocr:
            pipeline_options.ocr_options = ocr_options()
        # The formula model only runs (and loads) when a page has formulas.
        pipeline_options.do_formula_enrichment = formulas
        option = {"pipeline_options": pipeline_options}
        if pdfium:
            from docling.backend.pypdfium2_backend import PyPdfiumDocumentBackend

            option["backend"] = PyPdfiumDocumentBackend
        _converters[key] = DocumentConverter(format_options={InputFormat.PDF: PdfFormatOption(**option)})
    return _converters[key]


def page_runs(pages: list) -> list:
    """[1, 2, 3, 7, 8] → [(1, 3), (7, 8)]."""
    runs = []
    for page in sorted(pages):
        if runs and page == runs[-1][1] + 1:
            runs[-1] = (runs[-1][0], page)
        else:
            runs.append((page, page))
    return runs


def describe_pages(pages: list) -> str:
    return ", ".join(str(a) if a == b else f"{a}-{b}" for a, b in page_runs(pages))


def convert_pages(input_path: Path, pages, ocr: bool, formulas: bool, pdfium: bool = False) -> dict:
    """Docling's Markdown of these pages (all when pages is None) → {page number: text}."""
    converter = pdf_converter(ocr, formulas, pdfium)
    texts = {}
    for page_range in [None] if pages is None else page_runs(pages):
        document = convert_pdf(converter, input_path, page_range).document
        for page_no in document.pages:
            texts[page_no] = tidy_formulas(normalize_text(document.export_to_markdown(page_no=page_no).strip()))
    return texts


def paged_markdown(input_path: Path, ocr: str = "auto", formulas: bool = False) -> tuple:
    """A PDF's full text, one block per page opened by "<!-- page N -->" (N = page index in the
    PDF), so text can be traced back to its page for citations and for jumping to it in the reader.

    Each page is read the best way it allows: from the PDF's text; with pypdfium2's reader when
    Docling's own garbles or loses it; and with OCR only the pages that need it (scans, and text no
    reader gets right). ocr: "auto", "always" (every page) or "never". → (markdown, pages,
    report) where report has ocr_pages, reread_pages and check_pages (still unusable)."""
    survey = survey_pages(input_path)
    by_page = {entry["page"]: entry for entry in survey or []}
    all_pages = sorted(by_page) if survey is not None else None
    if ocr == "always":
        ocr_pages = list(all_pages) if all_pages is not None else None
    elif ocr == "auto" and survey is not None:
        ocr_pages = [entry["page"] for entry in survey if entry["scan"] or entry["garbled"]]
    else:
        ocr_pages = []
    texts = {}
    reread = []
    still = []
    if ocr_pages is None:
        emit("progress", message="Reading the pages with OCR")
        texts = convert_pages(input_path, None, True, formulas)
        ocr_pages = sorted(texts)
    else:
        text_pages = None if all_pages is None else [page for page in all_pages if page not in ocr_pages]
        if text_pages is None or text_pages:
            emit("progress", message="Reading the PDF's text")
            texts = convert_pages(input_path, text_pages, False, formulas)
        reread = [page for page in sorted(texts) if page not in ocr_pages and page_problem(texts[page], by_page.get(page))]
        if reread and survey is not None:
            emit("progress", message=f"Reading pages {describe_pages(reread)} again with another text reader")
            again = convert_pages(input_path, [page for page in reread if not by_page[page]["garbled"]], False, formulas, pdfium=True)
            texts.update(again)
        still = [page for page in reread if page_problem(texts.get(page, ""), by_page.get(page))]
        reread = [page for page in reread if page not in still]
        if ocr == "auto":
            ocr_pages = sorted(set(ocr_pages) | set(still))
        if ocr_pages:
            emit("progress", message=f"Reading pages {describe_pages(ocr_pages)} with OCR")
            texts.update(convert_pages(input_path, ocr_pages, True, formulas))
    check = sorted(
        {page for page in ocr_pages if ocr_failed(texts.get(page, ""), by_page.get(page))}
        | {page for page in still if page not in ocr_pages}
    )
    numbers = all_pages if all_pages is not None else sorted(texts)
    parts = [f"<!-- page {page} -->\n\n{texts[page]}" if texts.get(page) else f"<!-- page {page} -->" for page in numbers]
    report = {"ocr_pages": sorted(ocr_pages), "reread_pages": sorted(reread), "check_pages": check}
    return "\n\n".join(parts) + "\n", len(parts), report


def word_markdown(input_path: Path) -> str:
    # A Word file has no pages: Docling reads its structure (headings, paragraphs, tables) directly.
    document = DocumentConverter().convert(str(input_path)).document
    return normalize_text(document.export_to_markdown().strip()) + "\n"


def convert_fulltext(input_path: Path, output_path: Path, ocr: str = "auto", formulas: bool = False) -> dict:
    """ocr: "auto" (only the pages that need it), "always" (every page) or "never".
    formulas: convert formulas to LaTeX (otherwise they are marked "[formula not converted]").
    A .docx is converted as it is, without pages, OCR or formula recognition."""
    suffix = input_path.suffix.lower()
    if not input_path.is_file() or suffix not in (".pdf", ".docx"):
        raise ValueError("The input is not a PDF or Word (.docx) file.")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    if suffix == ".docx":
        emit("progress", message="Reading the Word document")
        output_path.write_text(word_markdown(input_path), encoding="utf-8")
        return {"output": str(output_path.resolve()), "pages": 0, "ocr": False, "formulas": False, "ocr_pages": [], "reread_pages": [], "check_pages": []}
    emit("progress", message="Checking the pages")
    markdown, pages, report = paged_markdown(input_path, ocr, formulas)
    output_path.write_text(markdown, encoding="utf-8")
    return {"output": str(output_path.resolve()), "pages": pages, "ocr": bool(report["ocr_pages"]), "formulas": formulas, **report}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--output-dir", type=Path)
    parser.add_argument("--extract-images", action="store_true")
    parser.add_argument("--recognize-formulas", action="store_true")
    parser.add_argument("--fulltext", type=Path, help="Reference full text: write page-marked Markdown to this file.")
    parser.add_argument("--ocr", choices=["auto", "always", "never"], default="auto", help="With --fulltext: which pages to OCR: those that need it, every page, or none.")
    arguments = parser.parse_args()
    limit_formula_model()

    try:
        if arguments.fulltext:
            emit("success", **convert_fulltext(arguments.input, arguments.fulltext, arguments.ocr, arguments.recognize_formulas))
            return 0
        if not arguments.output_dir:
            raise ValueError("--output-dir is required.")
        output_path = convert(
            arguments.input,
            arguments.output_dir,
            extract_images=arguments.extract_images,
            recognize_formulas=arguments.recognize_formulas,
        )
        emit("success", output=str(output_path))
        return 0
    except Exception as error:
        emit("error", message=str(error))
        print(f"{type(error).__name__}: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
