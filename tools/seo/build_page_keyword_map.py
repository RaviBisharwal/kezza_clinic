#!/usr/bin/env python3
"""Build a candidate keyword map from the current canonical sitemap pages.

Keyword phrases are editorial candidates derived from visible page titles and
headings. This script does not estimate search volume, difficulty, or rank.
"""

from __future__ import annotations

import csv
import html
import re
import sys
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlparse


ROOT = Path(__file__).resolve().parents[2]
FRONTEND = ROOT / "frontend"
SITEMAP = FRONTEND / "sitemap.xml"
OUTPUT = ROOT / "docs" / "kezza-seo-page-map.csv"
SITEMAP_NS = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}
GENERIC_HEADINGS = {
    "faq", "faqs", "frequently asked questions", "related treatments",
    "related services", "book a consultation", "book consultation",
    "book your consultation", "contact us", "how it works", "our locations",
    "our clinics", "clinic locations", "get in touch", "ready to get started",
}
PROMOTIONAL_OR_UNVERIFIED = (
    "why discerning patients", "experienced surgeons", "personalized care",
    "personalised care", "doctor-led", "board-certified", "laser-proof",
    "guaranteed", "permanent.", "trusted by", "world-class", "world class",
    "real transformations", "real results", "our standard of care",
)


class PageParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.title_parts: list[str] = []
        self.description = ""
        self.robots = ""
        self.canonical = ""
        self.headings: list[tuple[str, str]] = []
        self._title = False
        self._active_heading: int | None = None
        self._heading_parts: list[str] = []
        self._skip_depth = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attrs_dict = dict(attrs)
        if tag in {"script", "style", "template"}:
            self._skip_depth += 1
        if tag == "title":
            self._title = True
        elif tag in {"h1", "h2", "h3"}:
            self._active_heading = int(tag[1])
            self._heading_parts = []
        elif tag == "meta":
            name = (attrs_dict.get("name") or "").lower()
            if name == "description":
                self.description = attrs_dict.get("content") or ""
            elif name == "robots":
                self.robots = attrs_dict.get("content") or ""
        elif tag == "link" and "canonical" in (attrs_dict.get("rel") or "").lower().split():
            self.canonical = attrs_dict.get("href") or ""

    def handle_endtag(self, tag: str) -> None:
        if tag == "title":
            self._title = False
        elif tag in {"h1", "h2", "h3"} and self._active_heading == int(tag[1]):
            text = normalize(" ".join(self._heading_parts))
            if text:
                self.headings.append((tag, text))
            self._active_heading = None
        elif tag in {"script", "style", "template"} and self._skip_depth:
            self._skip_depth -= 1

    def handle_data(self, data: str) -> None:
        if self._skip_depth:
            return
        if self._title:
            self.title_parts.append(data)
        if self._active_heading is not None:
            self._heading_parts.append(data)


def normalize(value: str) -> str:
    value = html.unescape(value)
    return re.sub(r"\s+", " ", value).strip()


def page_file(url: str) -> Path:
    path = unquote(urlparse(url).path)
    relative = path.lstrip("/")
    if not relative:
        return FRONTEND / "index.html"
    if path.endswith("/"):
        return FRONTEND / relative / "index.html"
    return FRONTEND / relative


def page_type(path: str) -> str:
    if path.startswith("/blog/"):
        return "Blog article" if path.rstrip("/") != "/blog" else "Blog index"
    if path.startswith("/doctors/"):
        return "Doctor profile"
    if path.startswith("/locations/"):
        return "Clinic location"
    if path.startswith("/offers/"):
        return "Offer landing page"
    if path in {"/about/", "/contact/", "/branches/", "/terms.html", "/reviews.html", "/doctor-videos.html"}:
        return "Clinic information"
    if path in {"/", "/before-after.html", "/book-appointment.html", "/cost-estimator.html", "/face-scanner.html"}:
        return "Utility or homepage"
    if path in {"/hair-services.html", "/skin-services.html", "/permanent-makeup.html", "/cosmetic-surgery/", "/weight-loss/"}:
        return "Treatment category"
    if path.startswith("/hi/"):
        return "Hindi service page"
    return "Treatment or service page"


def intent_for(kind: str) -> str:
    if kind == "Blog article":
        return "Informational"
    if kind == "Offer landing page":
        return "Transactional"
    if kind == "Doctor profile":
        return "Navigational / informational"
    if kind == "Clinic location":
        return "Local / navigational"
    if kind in {"Utility or homepage", "Clinic information"}:
        return "Navigational / transactional"
    return "Commercial / consultation"


def primary_candidate(title: str, path: str) -> str:
    candidate = re.split(r"\s+\|\s+", title, maxsplit=1)[0].strip()
    candidate = re.split(r"\s+[–—:]\s*", candidate, maxsplit=1)[0].strip()
    candidate = candidate.rstrip(" .|–—:")
    if not candidate:
        candidate = path.strip("/").replace("/", " ").replace("-", " ") or "Kezza Clinic"
    return candidate


def secondary_candidates(primary: str, title: str, headings: list[tuple[str, str]]) -> str:
    candidates: list[str] = []
    for level, text in headings:
        cleaned = normalize(text).strip(" .:–—")
        lower = cleaned.casefold()
        if not cleaned or len(cleaned) < 8 or len(cleaned) > 100:
            continue
        if lower in GENERIC_HEADINGS or lower == primary.casefold():
            continue
        if any(term in lower for term in PROMOTIONAL_OR_UNVERIFIED) or re.search(r"\b\d+(?:\.\d+)?\s?%|\b\d+\+\s*(?:cases|patients|grafts|reviews)", lower):
            continue
        if any(cleaned.casefold() == existing.casefold() for existing in candidates):
            continue
        candidates.append(cleaned)
        if len(candidates) >= 3:
            break

    title_parts = re.split(r"\s+[–—:]\s*", title, maxsplit=1)
    if len(title_parts) > 1:
        service, _, location = primary.partition(" in ")
        suffix_terms = [part.strip(" .") for part in re.split(r"\s*(?:&|,|/|\bvs\b)\s*", title_parts[1], flags=re.IGNORECASE) if part.strip(" .")]
        for modifier in suffix_terms:
            modifier_l = modifier.casefold()
            if modifier_l in {"fue", "dhi"} and service:
                derived = f"{modifier.upper()} {service} in {location}".strip()
            elif modifier_l in {"cost", "price"} and service:
                derived = f"{service} cost in {location}".strip()
            elif modifier_l in {"sessions", "recovery", "safety", "risks", "results"} and service:
                derived = f"{service} {modifier_l} in {location}".strip()
            elif location:
                derived = f"{modifier} in {location}".strip()
            else:
                derived = modifier
            if derived.casefold() != primary.casefold() and all(derived.casefold() != item.casefold() for item in candidates):
                candidates.append(derived)
            if len(candidates) >= 5:
                break
    if len(candidates) < 2:
        parts = [part.strip() for part in re.split(r"[:,/&]", primary) if len(part.strip()) > 3]
        for part in parts:
            if part.casefold() != primary.casefold() and all(part.casefold() != x.casefold() for x in candidates):
                candidates.append(part)
            if len(candidates) >= 2:
                break
    return " | ".join(candidates) if candidates else "Needs editorial keyword review"


def geography(url: str, text: str) -> str:
    blob = f"{url} {text}".casefold()
    cities = [city for city in ("Jaipur", "Sikar", "Ajmer") if city.casefold() in blob]
    if cities:
        return ", ".join(cities)
    return "Not specified on page"


def main() -> int:
    root = ET.parse(SITEMAP)
    urls = [node.text.strip() for node in root.findall(".//s:loc", SITEMAP_NS) if node.text and node.text.strip()]
    if len(urls) != len(set(urls)):
        raise SystemExit("Sitemap contains duplicate URLs")

    rows: list[dict[str, str]] = []
    errors: list[str] = []
    for url in urls:
        file_path = page_file(url)
        if not file_path.is_file():
            errors.append(f"Missing local page for sitemap URL: {url}")
            continue
        parser = PageParser()
        parser.feed(file_path.read_text(encoding="utf-8", errors="replace"))
        title = normalize(" ".join(parser.title_parts))
        h1 = next((text for tag, text in parser.headings if tag == "h1"), "")
        route = urlparse(url).path
        kind = page_type(route)
        canonical_matches = parser.canonical.rstrip("/") == url.rstrip("/")
        noindex = "noindex" in parser.robots.casefold()
        if not title or not h1:
            errors.append(f"Missing title or H1: {url}")
        if not canonical_matches:
            errors.append(f"Canonical mismatch: {url} -> {parser.canonical or '(missing)'}")
        if noindex:
            errors.append(f"Sitemap contains noindex URL: {url}")

        primary = primary_candidate(title, route)
        visible_topics = " ".join([title, h1, *(text for _, text in parser.headings)])
        rows.append({
            "URL": url,
            "Page Type": kind,
            "Geographic Target": geography(url, visible_topics),
            "Search Intent": intent_for(kind),
            "Primary Keyword Candidate": primary,
            "Secondary Keyword Candidates": secondary_candidates(primary, title, parser.headings),
            "SEO Title": title,
            "H1": h1,
            "Indexability": "Indexable (sitemap; verify Search Console status)",
            "Search Volume": "Not available — no authorized keyword dataset",
            "Keyword Difficulty": "Not available — no authorized keyword dataset",
            "Current Rank": "Requires Search Console access",
            "Evidence": "Candidate phrases derived from current title and visible headings; validate before prioritizing",
        })

    if errors:
        print("\n".join(errors), file=sys.stderr)
        return 1
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with OUTPUT.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    print(f"Wrote {len(rows)} sitemap-backed candidate keyword rows to {OUTPUT.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
