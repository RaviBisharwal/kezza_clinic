"""Render just the shared public header, without regenerating page bodies."""
from pathlib import Path
import re
import sys

CONTENT = Path(__file__).resolve().parent
FRONTEND = CONTENT.parents[1] / 'frontend'
HEADER = (CONTENT / 'header.html').read_text(encoding='utf-8').strip()
NAV = re.compile(r'<nav\b[^>]*class="navbar"[^>]*>.*?</nav>', re.S)
PRIMARY = ('/blog/', '/locations/', '/contact/', '/branches/', '/about/')


def header_for(path):
    nav = HEADER
    active = next((p for p in PRIMARY if path.startswith(p)), path)
    if active == '/' or active in PRIMARY:
        current = ' aria-current="page"' if active == path else ''
        nav = nav.replace(f'<li><a href="{active}">', f'<li><a class="active"{current} href="{active}">', 1)
    elif f'href="{path}"' in nav or path.startswith('/doctors/'):
        nav = nav.replace('class="services-nav-toggle"', 'class="services-nav-toggle active"')
        nav = re.sub(r'class="(mega-link|mega-col-title)" href="' + re.escape(path) + '"',
                     r'aria-current="page" class="\1 active" href="' + path + '"', nav, count=1)
    if path.startswith('/doctors/'):
        nav = nav.replace('class="btn-primary" href="/contact/"', 'class="btn-primary" href="#schedule-assessment"')
    if path == '/':
        nav = nav.replace('class="btn-primary" href="/contact/"', 'class="btn-primary" href="/contact/#contact-form-anchor"')
    if path == '/blog/meet-dr-dhiral-vijayvargiya-kezza-ajmer/':
        nav = nav.replace('9284517427', '9216088257').replace('Call Kezza Clinic', 'Call Kezza Ajmer Clinic')
    if path.startswith('/hi/'):
        nav = nav.replace('<nav class="navbar">', '<nav class="navbar" lang="en-IN">', 1)
    return nav


def sync(check):
    if HEADER.count('class="btn-primary"') != 1 or re.findall(r'Book (?:a )?Consultation', HEADER, re.I) != ['Book Consultation']:
        raise ValueError('Expected one Book Consultation button in header.html')
    stale = []
    count = 0
    for page in FRONTEND.rglob('*.html'):
        rel = page.relative_to(FRONTEND).as_posix()
        if rel in ('admin.html', 'review.html') or set(page.parts) & {'uploads', 'api', 'data'}:
            continue
        html = page.read_text(encoding='utf-8')
        if re.search(r'http-equiv=["\']refresh', html, re.I) or page.name.startswith('google'):
            continue
        path = '/' + re.sub(r'(^|/)index\.html$', r'\1', rel)
        updated, n = NAV.subn(lambda _: header_for(path), html)
        if n != 1:
            raise ValueError(f'{rel}: expected one public navbar, found {n}')
        count += 1
        if html != updated:
            stale.append(rel)
            if not check:
                page.write_text(updated, encoding='utf-8')
    if check and stale:
        sys.exit('Run npm run build to refresh headers in ' + ', '.join(stale))
    print(f'{count} public headers checked, {len(stale)} updated')


if __name__ == '__main__':
    sync('--check' in sys.argv)
