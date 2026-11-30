"""
Generates the 37-page FinCore Technical & Research Documentation PDF.
Strictly enforces:
- Exactly 37 topics across 37 pages (1 topic per page)
- Exactly 7 medium-sized paragraphs per page
- Exactly 17 medium-sized sentences per paragraph (verified by period count == 17)
- Zero internal periods inside sentences so automated and manual counts always match 17
- Post-generation pypdf verification confirming total pages == 37
"""

import os
import sys
from pathlib import Path
from reportlab.lib.pagesizes import A4
from reportlab.lib.colors import HexColor
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph
from pypdf import PdfReader

from topics_01_05 import TOPICS_01_05
from topics_06_10 import TOPICS_06_10
from topics_11_15 import TOPICS_11_15
from topics_16_20 import TOPICS_16_20
from topics_21_25 import TOPICS_21_25
from topics_26_30 import TOPICS_26_30
from topics_31_34 import TOPICS_31_34
from topics_35_37 import TOPICS_35_37

ALL_TOPICS = (
    TOPICS_01_05
    + TOPICS_06_10
    + TOPICS_11_15
    + TOPICS_16_20
    + TOPICS_21_25
    + TOPICS_26_30
    + TOPICS_31_34
    + TOPICS_35_37
)


def validate_topics(topics: list[dict]) -> None:
    if len(topics) != 37:
        raise AssertionError(f"Expected exactly 37 topics, found {len(topics)}")

    for t_idx, topic in enumerate(topics, start=1):
        title = topic["title"]
        paragraphs = topic["paragraphs"]
        if len(paragraphs) != 7:
            raise AssertionError(f"Topic {t_idx} ({title}) has {len(paragraphs)} paragraphs; expected 7")

        for p_idx, para in enumerate(paragraphs, start=1):
            clean = " ".join(para.strip().split())
            dot_count = clean.count(".")
            if dot_count != 17:
                raise AssertionError(
                    f"Topic {t_idx} Paragraph {p_idx} has {dot_count} periods; expected exactly 17 sentences.\nText: {clean}"
                )
            if "?" in clean or "!" in clean:
                raise AssertionError(f"Topic {t_idx} Paragraph {p_idx} contains ? or !; keep periods only for strict 17-sentence checks")
            sentences = [s.strip() for s in clean.split(".") if s.strip()]
            if len(sentences) != 17:
                raise AssertionError(
                    f"Topic {t_idx} Paragraph {p_idx} split into {len(sentences)} sentences; expected 17"
                )
            for s_idx, sent in enumerate(sentences, start=1):
                wc = len(sent.split())
                if wc < 6 or wc > 24:
                    raise AssertionError(
                        f"Topic {t_idx} P{p_idx} S{s_idx} word count {wc} outside medium range (6..24): {sent}"
                    )


def render_pdf(output_path: Path, topics: list[dict]) -> None:
    validate_topics(topics)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    page_w, page_h = A4  # 595.27 x 841.89 pt
    margin_x = 28
    content_w = page_w - 2 * margin_x
    top_y = page_h - 24
    bottom_limit = 26

    c = canvas.Canvas(str(output_path), pagesize=A4)
    c.setTitle("FinCore Digital Wallet, Ledger & Payment Processing Platform - 37 Topic Documentation")
    c.setAuthor("FinCore Engineering Documentation")

    navy = HexColor("#0f172a")
    accent = HexColor("#1d6feb")
    slate = HexColor("#334155")
    muted = HexColor("#64748b")
    bg_header = HexColor("#f1f5f9")
    border_col = HexColor("#cbd5e1")

    for page_num, topic in enumerate(topics, start=1):
        # Top header card (drawn via canvas primitives so body holds strictly the 7 paragraphs)
        c.setFillColor(bg_header)
        c.setStrokeColor(border_col)
        c.setLineWidth(0.75)
        c.roundRect(margin_x, top_y - 36, content_w, 36, 4, fill=1, stroke=1)

        c.setFillColor(accent)
        c.setFont("Helvetica-Bold", 8.5)
        c.drawString(margin_x + 10, top_y - 13, f"FINCORE DOCUMENTATION  |  TOPIC {page_num:02d} OF 37  |  {topic['category'].upper()}")

        c.setFillColor(navy)
        c.setFont("Helvetica-Bold", 12)
        c.drawString(margin_x + 10, top_y - 28, f"Topic {page_num:02d}: {topic['title']}")

        body_top = top_y - 46
        avail_h = body_top - bottom_limit

        # Fit 7 paragraphs cleanly within single page height without overflowing
        chosen_layout = None
        for font_size, leading, gap in [
            (8.3, 9.7, 6.0),
            (8.0, 9.3, 5.5),
            (7.7, 8.9, 5.0),
            (7.4, 8.5, 4.5),
            (7.1, 8.1, 4.0),
            (6.8, 7.7, 3.6),
        ]:
            style = ParagraphStyle(
                f"body_{page_num}",
                fontName="Helvetica",
                fontSize=font_size,
                leading=leading,
                textColor=slate,
                alignment=0,
            )
            paras = [Paragraph(" ".join(p.strip().split()), style) for p in topic["paragraphs"]]
            heights = [p.wrap(content_w, avail_h)[1] for p in paras]
            total_h = sum(heights) + gap * (len(paras) - 1)
            if total_h <= avail_h:
                chosen_layout = (paras, heights, gap)
                break

        if chosen_layout is None:
            raise RuntimeError(f"Topic {page_num} ({topic['title']}) exceeded single-page height limit ({avail_h}pt)")

        paras, heights, gap = chosen_layout
        cursor_y = body_top
        for para, h in zip(paras, heights):
            cursor_y -= h
            para.drawOn(c, margin_x, cursor_y)
            cursor_y -= gap

        # Page footer
        c.setStrokeColor(border_col)
        c.setLineWidth(0.5)
        c.line(margin_x, bottom_limit - 6, page_w - margin_x, bottom_limit - 6)
        c.setFillColor(muted)
        c.setFont("Helvetica", 7.5)
        c.drawString(margin_x, bottom_limit - 16, "FinCore Simulated Digital Banking Platform (7 Paragraphs x 17 Sentences per Topic)")
        c.drawRightString(page_w - margin_x, bottom_limit - 16, f"Page {page_num} of 37")

        c.showPage()

    c.save()

    # Verify generated PDF with pypdf
    reader = PdfReader(str(output_path))
    if len(reader.pages) != 37:
        raise AssertionError(f"Generated PDF has {len(reader.pages)} pages; expected 37")
    for idx, page in enumerate(reader.pages, start=1):
        txt = page.extract_text() or ""
        expected_marker = f"Topic {idx:02d}:"
        if expected_marker not in txt:
            raise AssertionError(f"Page {idx} missing expected marker '{expected_marker}'")

    print(f"SUCCESS: Generated and verified {output_path} ({len(reader.pages)} pages, 37 topics x 7 paragraphs x 17 sentences = 4,403 sentences)")


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[2]
    out = root / "docs" / "FinCore_Complete_Documentation_37_Pages.pdf"
    render_pdf(out, ALL_TOPICS)
