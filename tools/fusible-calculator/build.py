#!/usr/bin/env python3
"""Assemble ../../fusible-calculator.html from src.html, engine.js and app.js.
Run the tests first: node tools/fusible-calculator/test.js"""
import pathlib
here = pathlib.Path(__file__).resolve().parent
page = (here / 'src.html').read_text()
page = page.replace('/*@@ENGINE@@*/', (here / 'engine.js').read_text()).replace('/*@@APP@@*/', (here / 'app.js').read_text())
out = here.parent.parent / 'fusible-calculator.html'
if not out.exists() or out.read_text() != page:
    out.write_text(page)
print(out, len(page), 'bytes')
