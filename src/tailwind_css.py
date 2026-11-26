#!/usr/bin/env python3
"""Compile the page's Tailwind classes into CSS with the official tailwindcss 3.4.17 tool.

PURPOSE
    Up to version 5.0d the page carried Tailwind's "Play CDN" script (407 KB), which turned the
    class names in the page (for example "px-2 text-slate-400") into CSS in the browser at every
    start. That script bundles about a dozen other packages whose licence notices the page did not
    carry, it has no licence banner of its own, and Tailwind calls it "designed for development
    purposes only". So it was replaced by compiled CSS (MARVIN 1.0).
    This module writes that CSS once, at build time; build.py puts it in the page.

HOW IT WORKS
    1. The page as build.py assembled it (all markup, every js/*.js file, the About and Examples
       tabs) is written to tailwind/content_snapshot.html. The tool scans that text for every word
       that looks like a Tailwind class and writes a CSS rule only for those.
    2. The theme of themes.py (colour scales pointing at CSS variables, font sizes following the
       text-size setting, darkMode "class") is written to tailwind/build_theme.json; the
       configuration tailwind/tailwind.config.js reads both files.
    3. `npx tailwindcss --minify` runs in tailwind/ (node_modules from `npm ci` there) and writes
       tailwind/compiled.css, which is returned as text.

INPUTS
    page_html      the assembled page (str, HTML), before the libraries are inlined.
    tailwind/      package.json + package-lock.json (tailwindcss 3.4.17, exact version), the
                   config and input.css; `npm ci --ignore-scripts` in that folder installs the tool.
    Node.js        `npx` on the PATH (tested with Node 24).

OUTPUTS
    The compiled, minified CSS (str). Files written (all git-ignored, rewritten at every build):
    tailwind/content_snapshot.html, tailwind/build_theme.json, tailwind/compiled.css.

DEPENDENCIES
    Python standard library (json, os, shutil, subprocess, sys, argparse); themes.py from this
    folder; Node.js with npx; tailwindcss 3.4.17 in tailwind/node_modules (build time only:
    nothing of the tool goes into the page, only the CSS it writes).

ASSUMPTIONS
    - No class name is built from pieces at run time (checked Nov 16 2026: the only such places,
      js/09_history.js, js/21_settings.js and js/34_canvasplus.js, build MARVIN's own "dp-"
      classes, which are defined in css/*.css, not Tailwind ones).
    - The CSS goes last in <head>, where the Play script appended its <style>, so the order of the
      cascade relative to css/app.css and css/ui50.css is the same as in 5.0d.

EXAMPLE
    python3 tailwind_css.py --page dist.html --out /tmp/tw.css     # compile from a built page
    (build.py calls compile_css(page_html, problems) itself; the command line is for checks.)
"""

# argparse builds the command line and its --help text.
import argparse

# json writes the theme dict as JSON text that Node's require() can read.
import json

# os joins paths and checks that files exist.
import os

# shutil.which finds a program on the PATH (returns None when it is not there).
import shutil

# subprocess runs the tailwindcss tool as a separate program and waits for it.
import subprocess

# sys gives sys.exit() and lets this folder be searched for themes.py.
import sys

# HERE is the folder of this file (src/); TW_DIR the folder of the build tool (src/tailwind/).
HERE = os.path.dirname(os.path.abspath(__file__))
TW_DIR = os.path.join(HERE, "tailwind")

# The exact tool version. package.json pins it; this constant lets the build refuse another one.
TAILWIND_VERSION = "3.4.17"

# themes.py (same folder) gives tailwind_theme(): {"darkMode": "class", "theme": {"extend": {...}}}.
sys.path.insert(0, HERE)
import themes  # noqa: E402  (import after the sys.path change)


def installed_tool_version():
    """Return the version string of tailwind/node_modules/tailwindcss, or None when it is not installed.

    Reads node_modules/tailwindcss/package.json (a JSON file whose "version" key is, e.g., "3.4.17").
    Returns
        str or None: "3.4.17" after `npm ci` in tailwind/; None when node_modules is missing.
    """
    # `os.path.join` glues the folder names with "/", giving .../src/tailwind/node_modules/tailwindcss/package.json.
    package_file = os.path.join(TW_DIR, "node_modules", "tailwindcss", "package.json")
    # `os.path.isfile` is False when the file (or its folder) does not exist: the tool was never installed.
    if not os.path.isfile(package_file):
        # None tells the caller "not installed" (it then reports how to install it).
        return None
    # `with open(...) as f` opens the file for reading text (UTF-8) and closes it when the block ends.
    with open(package_file, encoding="utf-8") as f:
        # `json.load` turns the JSON text into a Python dict, e.g. {"name": "tailwindcss", "version": "3.4.17", ...}.
        package_info = json.load(f)
    # `dict.get(key)` returns the value, or None when the key is missing (a damaged file).
    # DEBUG CHECK: "3.4.17".
    return package_info.get("version")


def compile_css(page_html, problems):
    """Return the minified Tailwind CSS for the class names in `page_html`.

    Parameters
        page_html (str): the assembled page (markup plus inline scripts), before vendor inlining.
        problems (list of str): build.py's list of problems; a failure is appended here (the build
            then stops with "PROBLEMS:") and an empty string is returned.
    Returns
        str: the CSS, starting with a "/*! Tailwind CSS v3.4.17 ... MIT License" banner written here.
    """
    # 1. The tool must be the pinned version. A missing node_modules means `npm ci` was not run.
    # `version` is a string such as "3.4.17", or None (see installed_tool_version above).
    version = installed_tool_version()
    # Any other version could write different CSS, so the build refuses it instead of guessing.
    if version != TAILWIND_VERSION:
        # `problems.append` adds one sentence to build.py's list; build.py prints the list and stops.
        problems.append(
            f"tailwindcss {TAILWIND_VERSION} is not installed in tailwind/node_modules (found {version}); "
            "run: cd tailwind && npm ci --ignore-scripts"
        )
        # An empty string = "no CSS"; the caller never uses it because the problem stops the build.
        return ""
    # `shutil.which("npx")` searches the folders of the PATH variable and returns the full path of the
    # program npx (Node's package runner), e.g. "/usr/local/bin/npx", or None.
    npx_program = shutil.which("npx")
    # Without npx the tool cannot be started.
    if npx_program is None:
        problems.append("npx (Node.js) not found on the PATH; it runs the tailwindcss build tool")
        # No CSS (the build stops on the problem above).
        return ""

    # 2. Write the two inputs that tailwind.config.js reads.
    # The page text the tool scans for class names (tailwind.config.js lists this file as "content").
    snapshot_path = os.path.join(TW_DIR, "content_snapshot.html")
    # Mode "w" creates the file or empties an existing one (it is a git-ignored build product).
    with open(snapshot_path, "w", encoding="utf-8") as f:
        # DEBUG CHECK: the file has the same size as page_html (a few MB).
        f.write(page_html)
    # The theme (colours as CSS variables, font sizes) that tailwind.config.js reads with require().
    theme_path = os.path.join(TW_DIR, "build_theme.json")
    with open(theme_path, "w", encoding="utf-8") as f:
        # indent=1 keeps the file readable when it is opened to debug a missing colour.
        json.dump(themes.tailwind_theme(), f, indent=1)

    # 3. Run the tool. The command, as a list (no shell, so no quoting problems):
    #    npx --no-install tailwindcss -c tailwind.config.js -i input.css -o compiled.css --minify
    #    --no-install: use only the locally installed tool, never download one.
    #    cwd=TW_DIR: npx finds node_modules/.bin/tailwindcss there.
    #    capture_output=True keeps the tool's messages; they are shown only when it fails.
    # Where the tool writes its result (-o compiled.css, relative to cwd=TW_DIR).
    output_path = os.path.join(TW_DIR, "compiled.css")
    # `os.path.exists` is True for any existing file or folder at that path.
    if os.path.exists(output_path):
        # Remove the previous result, so a failed run can never leave an old file to be used.
        os.remove(output_path)
    # The program and its arguments, one list item each (see the command written out above).
    command = [npx_program, "--no-install", "tailwindcss", "-c", "tailwind.config.js",
               "-i", "input.css", "-o", "compiled.css", "--minify"]
    # `subprocess.run` starts the program, waits until it ends and returns a CompletedProcess object:
    # .returncode (0 = success), .stdout and .stderr (str, because text=True).
    result = subprocess.run(command, cwd=TW_DIR, capture_output=True, text=True)
    # A non-zero exit or no output file means the CSS was not written.
    if result.returncode != 0 or not os.path.isfile(output_path):
        # `.strip()[-500:]` removes surrounding blank lines and keeps the last 500 characters of the
        # tool's error output (where the reason is), so the build message stays short.
        problems.append(f"tailwindcss failed (exit {result.returncode}): {result.stderr.strip()[-500:]}")
        return ""

    # Read the CSS the tool wrote (one long minified line).
    with open(output_path, encoding="utf-8") as f:
        # DEBUG CHECK: len(css_text) is some tens of thousands of characters.
        css_text = f.read()

    # 4. A licence banner. The 3.4.17 tool writes none, so the build adds one; "/*!" marks a comment
    #    that minifiers keep. It names Tailwind's licence and the modern-normalize code that
    #    Tailwind's Preflight base styles are based on; the full texts are in the About tab.
    banner = (
        f"/*! Tailwind CSS v{TAILWIND_VERSION} (https://tailwindcss.com), MIT License, Copyright (c) Tailwind Labs, Inc.\n"
        "    Compiled at build time for MARVIN (src/tailwind_css.py). Its Preflight base styles are based on\n"
        "    modern-normalize (MIT License; Copyright (c) Nicolas Gallagher, Jonathan Neal, Sindre Sorhus).\n"
        "    Full licence texts: About tab and THIRD_PARTY_NOTICES.md. */\n"
    )
    # `+` joins the two strings: the banner first, then the CSS.
    css_text = banner + css_text

    # 5. Checks on the result.
    # DEBUG CHECK: len(css_text) is a few tens of kilobytes (5.0d's Play script was 407 KB of code).
    if "--tw-" not in css_text:
        problems.append("compiled Tailwind CSS looks empty (no --tw- variables)")
    # Inlined into a <style> element, the text must not close that element early.
    # `.lower()` makes the test case-blind ("</STYLE" would close the element too).
    if "</style" in css_text.lower():
        problems.append("compiled Tailwind CSS contains </style and cannot be inlined")
    # The CSS, ready for style_element() below.
    return css_text


def style_element(css_text):
    """Return the <style> element that build.py puts at the marker <!--@@tailwind_css@@-->.

    The id "dpTailwind" lets a test or a debugger find the element (document.getElementById).
    """
    # String concatenation: opening tag, the CSS, a new line and the closing tag (indented like page.html).
    return '<style id="dpTailwind">\n' + css_text + "\n    </style>"


def main() -> None:
    """Command line: compile the CSS for an already built page and write it to --out."""
    # `argparse.ArgumentParser` collects the options below and writes --help from their help texts.
    parser = argparse.ArgumentParser(description="Compile the Tailwind CSS for a MARVIN page (tailwindcss 3.4.17).")
    parser.add_argument("--page", required=True, help="an HTML page whose class names are compiled (for example dist.html)")
    parser.add_argument("--out", required=True, help="CSS file to write (refused if it exists, unless --overwrite)")
    # action="store_true": the option takes no value; it is False unless given.
    parser.add_argument("--overwrite", action="store_true", help="replace --out if it exists")
    # `parse_args` reads sys.argv; `arguments.page`, `.out` and `.overwrite` hold the values.
    arguments = parser.parse_args()
    # Input check: the page must exist. `sys.exit(text)` prints the text and ends with exit status 1.
    if not os.path.isfile(arguments.page):
        sys.exit(f"page not found: {arguments.page}")
    # Never overwrite silently (AGENTS.md section 7).
    if os.path.exists(arguments.out) and not arguments.overwrite:
        sys.exit(f"{arguments.out} exists; add --overwrite to replace it")
    # The whole page as one string.
    with open(arguments.page, encoding="utf-8") as f:
        page_html = f.read()
    # compile_css fills this list with problem sentences, if any.
    problems = []
    css_text = compile_css(page_html, problems)
    # A non-empty list is "true": report all problems in one line and exit with status 1.
    if problems:
        sys.exit("; ".join(problems))
    # Write the CSS to --out.
    with open(arguments.out, "w", encoding="utf-8") as f:
        f.write(css_text)
    # `{:,}` prints the number with thousands separators, e.g. "38,412".
    print(f"{arguments.out}: {len(css_text):,} bytes of CSS")


# `__name__` is "__main__" only when the file is run as a program (python3 tailwind_css.py ...), not
# when build.py imports it; so importing never starts the command line.
if __name__ == "__main__":
    main()
