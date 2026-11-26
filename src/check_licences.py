#!/usr/bin/env python3
"""Check that a built MARVIN page carries every licence notice it must carry.

PURPOSE
    The page (src/dist.html, made by build.py) is one HTML file that contains other people's code
    (Tailwind, three.js, pako, Lucide, jsfive), fonts (Inter, JetBrains Mono) and data (colour
    tables from bicpl, Matplotlib, ...). Their licences say that their copyright line and licence
    text must travel with every copy. This script reads a built page and the generated
    THIRD_PARTY_NOTICES.md and fails (exit status 1) when any required notice is missing, so a
    later build can never drop a notice silently (MARVIN 1.0, licence plan package LP1).

WHAT IS CHECKED
    1. vendor/ : every file in src/vendor/ is listed in about.VENDOR_FILES, and the THIRD_PARTY row
       it names exists (a new library cannot enter the page without a notice row).
    2. rows    : for every row of about.THIRD_PARTY, the About tab of the page shows the component
       name, its licence name and its copyright line.
    3. texts   : the full text of every licence file named by a row (src/licenses/*.txt) is in the
       About tab of the page and in THIRD_PARTY_NOTICES.md (compared with white space collapsed,
       because HTML and Markdown may re-wrap nothing but we do not want to depend on it).
    4. SPDX    : every "SPDX-License-Identifier: X" in the header comments of src/js/*.js is listed
       in about.LICENSE_REFS, and the licence text it refers to is in the page.
    5. extras  : fixed phrases that the licences ask for and that a row alone does not prove:
       MARVIN's own MIT text, the "Modified for MARVIN" header of the patched jsfive copy,
       the Matplotlib change summary, pyfive's BSD conditions and Turbo's Google copyright line;
       5b: no FreeSurfer label names, table or licence text in the page (MARVIN 1.0, decision L4).
    6. banners : the first licence banner comment ("/*!" or "@license") of each vendored script, if
       it has one, is still present in the page (the inlining must not strip it).

INPUTS
    --page     a built page (default: dist.html next to this script). HTML, UTF-8.
    --notices  the notices file (default: THIRD_PARTY_NOTICES.md next to this script). Markdown.
    The requirements themselves come from about.py (THIRD_PARTY, VENDOR_FILES, LICENSE_REFS) and
    from the files in licenses/, js/ and vendor/ next to this script.

OUTPUTS
    Text on standard output: one "PASS ..." or "FAIL ..." line per check, then a last line
    "check_licences: N pass, M fail". Nothing is written to disk.
    Exit status 0 when every check passes, 1 when any check fails, 2 for a missing input file.

DEPENDENCIES
    Python 3.8 or newer, standard library only (argparse, glob, html, os, re, sys), plus about.py
    from this folder.

ASSUMPTIONS
    - The About tab is the element <section id="aboutPanel"> ... </section> made by
      about.about_panel(); it contains no nested <section>.
    - Licence texts are inserted with html.escape() inside <pre>, so html.unescape() of the panel
      gives the original characters back.

EXAMPLE
    cd src && python3 build.py && python3 check_licences.py
    python3 check_licences.py --page ../versions/v5.0c_2026-11-12/mni_displaypad_v5.0c_2026-11-12.html
    (an old page is checked against today's requirements, so it is expected to fail)
"""

# `argparse` is Python's standard command-line parser; it builds --help from the add_argument calls.
import argparse

# `glob` lists file names that match a shell-style pattern such as "js/*.js".
import glob

# `html` gives html.unescape(), which turns "&amp;" back into "&", "&lt;" into "<", and so on.
import html

# `os` joins and splits file paths in a way that works on every operating system.
import os

# `re` is Python's regular-expression module; each pattern used below is explained where it is used.
import re

# `sys` gives sys.exit(), which ends the program with an exit status (0 = success).
import sys

# HERE is the folder that holds this script (src/). os.path.abspath(__file__) is the full path of
# this file; os.path.dirname() removes the file name and keeps the folder.
# DEBUG CHECK: HERE should end with ".../src".
HERE = os.path.dirname(os.path.abspath(__file__))

# Make "import about" find about.py in the same folder, also when the script is started from
# another folder. sys.path is the list of folders Python searches for modules; inserting at
# position 0 puts this folder first.
sys.path.insert(0, HERE)

# about.py is the single source of the About tab and of THIRD_PARTY_NOTICES.md (used by build.py).
# It provides:
#   about.THIRD_PARTY   list of rows (name, version, what, licence, copyright, [licence files])
#   about.VENDOR_FILES  dict: file name in vendor/ -> the row name (first column) that covers it
#   about.LICENSE_REFS  dict: SPDX identifier -> licence file name in licenses/
#   about.LIC           the full path of the licenses/ folder
import about  # noqa: E402  (the import must come after the sys.path change above)


def collapse_spaces(text):
    """Return `text` with every run of white space (spaces, tabs, new lines) replaced by one space.

    Parameters
        text (str): any text, for example a licence file or the text of the About tab.
    Returns
        str: the same characters with white space collapsed and stripped at both ends.
    Example
        collapse_spaces("a  b\\n c") -> "a b c"
    Reason: a licence text counts as present when its words appear in the same order; how the page
    wraps lines must not make the check fail.
    """
    # The pattern r"\s+" means: `\s` any white-space character, `+` one or more of them in a row.
    # re.sub replaces each such run with a single space " ".
    collapsed = re.sub(r"\s+", " ", text)

    # .strip() removes the spaces left at the start and the end.
    return collapsed.strip()


def read_text_file(path):
    """Return the whole content of a UTF-8 text file as one string.

    Parameters
        path (str): the file to read.
    Returns
        str: the file content.
    Raises
        FileNotFoundError when the file does not exist (handled in main()).
    """
    # `with open(...) as f` opens the file and closes it automatically at the end of the block.
    # encoding="utf-8" decodes the stored bytes as UTF-8 text (the page contains "©", "–", "é").
    with open(path, encoding="utf-8") as f:
        content = f.read()
    return content


def extract_about_text(page_html):
    """Return the visible text of the About tab of a built page, or None when there is no About tab.

    Parameters
        page_html (str): the whole HTML of a built page.
    Returns
        str or None: the text inside <section id="aboutPanel"> ... </section>, with the HTML tags
        removed, the HTML entities decoded (html.unescape) and white space collapsed.
    """
    # Find where the About section starts. str.find returns -1 when the text is not found.
    start = page_html.find('<section id="aboutPanel"')
    if start < 0:
        return None

    # The section ends at the first "</section>" after its start (about_panel() nests none).
    end = page_html.find("</section>", start)
    if end < 0:
        return None
    panel_html = page_html[start:end]

    # Remove the HTML tags. The pattern r"<[^>]+>" means: a "<", then `[^>]+` one or more
    # characters that are not ">", then ">". Each tag is replaced by a space so that words in
    # neighbouring cells do not run together.
    without_tags = re.sub(r"<[^>]+>", " ", panel_html)

    # Turn the entities back into characters ("&amp;" -> "&", "&quot;" -> '"', "&#x27;" -> "'").
    decoded = html.unescape(without_tags)

    # DEBUG CHECK: the result should start with "About MARVIN".
    return collapse_spaces(decoded)


def first_licence_banner(script_text):
    """Return the first licence banner comment of a vendored script, or None when it has none.

    A banner is a block comment that starts with "/*!" (minifiers keep those on purpose) or a block
    comment that contains "@license" within the first 2,000 characters of the file.

    Parameters
        script_text (str): the content of a .js file in vendor/.
    Returns
        str or None: the banner comment with white space collapsed.
    """
    # Only the head of the file is searched: banners stand at the top, and the minified code that
    # follows can be several hundred kilobytes long.
    head = script_text[:2000]

    # The pattern r"/\*.*?\*/" means: "/*", then `.*?` as few characters as possible, then "*/".
    # re.DOTALL lets "." also match new lines, so a banner over several lines is one match.
    for match in re.finditer(r"/\*.*?\*/", head, re.DOTALL):
        comment = match.group(0)
        if comment.startswith("/*!") or "@license" in comment:
            return collapse_spaces(comment)
    return None


class Report:
    """Collect PASS and FAIL lines and count them.

    Attributes
        passes (int): number of checks that passed.
        fails (int): number of checks that failed.
    """

    def __init__(self):
        # Both counters start at zero; check() adds one to the matching counter.
        self.passes = 0
        self.fails = 0

    def check(self, condition, message):
        """Print "PASS message" when `condition` is true, otherwise "FAIL message", and count it."""
        if condition:
            self.passes += 1
            print(f"PASS {message}")
        else:
            self.fails += 1
            print(f"FAIL {message}")


def check_vendor_files(report):
    """Check 1: every file in vendor/ names an existing THIRD_PARTY row in about.VENDOR_FILES."""
    # The names in the first column of THIRD_PARTY, for example "three.js" or "Inter (font)".
    row_names = [row[0] for row in about.THIRD_PARTY]

    # sorted(os.listdir(...)) lists the vendor/ folder in alphabetical order, so the output is stable.
    vendor_dir = os.path.join(HERE, "vendor")
    for file_name in sorted(os.listdir(vendor_dir)):
        # dict.get returns None when the file is not a key of VENDOR_FILES.
        covering_row = about.VENDOR_FILES.get(file_name)
        report.check(covering_row is not None, f"vendor/{file_name} is listed in about.VENDOR_FILES")
        if covering_row is not None:
            report.check(covering_row in row_names, f"vendor/{file_name}: THIRD_PARTY has the row '{covering_row}'")


def check_rows(report, about_text):
    """Check 2: the About tab shows each row's name, licence name and copyright line."""
    for name, _version, _what, licence_name, copyright_line, _files in about.THIRD_PARTY:
        # The row values are compared with collapsed white space, like the About text.
        for label, value in (("name", name), ("licence", licence_name), ("copyright", copyright_line)):
            report.check(collapse_spaces(value) in about_text, f"About tab shows the {label} of '{name}': {value[:70]}")


def licence_files_in_use():
    """Return the licence file names named by THIRD_PARTY rows, plus MARVIN's own, without repeats."""
    # MARVIN's own MIT text is shown first in the About tab (not a THIRD_PARTY row).
    names = ["marvin_MIT.txt"]
    for row in about.THIRD_PARTY:
        for file_name in row[5]:
            if file_name not in names:
                names.append(file_name)
    return names


def check_licence_texts(report, about_text, notices_text):
    """Check 3: the full text of every licence file in use is in the page and in the notices file."""
    for file_name in licence_files_in_use():
        # Read the licence file from licenses/ and collapse its white space for the comparison.
        licence_text = collapse_spaces(read_text_file(os.path.join(about.LIC, file_name)))
        report.check(licence_text in about_text, f"page carries the full text of licenses/{file_name}")
        # MARVIN's own MIT text lives in LICENSE at the repository root, not in the notices file.
        if file_name != "marvin_MIT.txt":
            report.check(licence_text in notices_text, f"THIRD_PARTY_NOTICES.md carries licenses/{file_name}")


def check_spdx_headers(report, about_text):
    """Check 4: every SPDX identifier in src/js/*.js is known and its licence text is in the page."""
    # identifier -> list of the js files that use it
    found = {}
    for path in sorted(glob.glob(os.path.join(HERE, "js", "*.js"))):
        # The pattern captures the identifier after "SPDX-License-Identifier:":
        #   `\s*` optional spaces, `([A-Za-z0-9.+-]+)` letters, digits, ".", "+" or "-" (SPDX ids
        #   such as "Apache-2.0" or "LicenseRef-Matplotlib"; a "LicenseRef-" id is project-defined).
        for identifier in re.findall(r"SPDX-License-Identifier:\s*([A-Za-z0-9.+-]+)", read_text_file(path)):
            found.setdefault(identifier, []).append(os.path.basename(path))
    for identifier, files in sorted(found.items()):
        licence_file = about.LICENSE_REFS.get(identifier)
        report.check(licence_file is not None, f"SPDX id {identifier} ({', '.join(files)}) is listed in about.LICENSE_REFS")
        if licence_file is not None:
            licence_text = collapse_spaces(read_text_file(os.path.join(about.LIC, licence_file)))
            report.check(licence_text in about_text, f"SPDX id {identifier}: page carries licenses/{licence_file}")
    # DEBUG CHECK: with the LP2 headers, `found` holds at least LicenseRef-Matplotlib and LicenseRef-MNI-bicpl.
    report.check(len(found) > 0, f"source files carry SPDX headers ({len(found)} identifiers)")


# Check 5: phrases that a row alone does not prove. (where to look, phrase, why it is required)
REQUIRED_PHRASES = [
    ("page", "Modified for MARVIN", "patched jsfive copy says it was modified (pyfive BSD; jsfive changes marked)"),
    ("about", "contains code ported from pyfive (BSD 3-Clause)", "jsfive row names the pyfive licence"),
    ("about", "Redistributions in binary form must reproduce the above copyright notice", "pyfive BSD-3 clause 2"),
    ("about", "rounded to 8-bit RGB; no other change", "Matplotlib licence: brief summary of the changes"),
    ("about", "released by their authors under CC0 1.0", "viridis family: authors' CC0 release credited"),
    ("about", "Copyright (c) 2017, Battelle Memorial Institute", "cmaputil (cividis) notice"),
    ("about", "Copyright (c) 2013-2023 Cole Bemis", "Feather MIT notice (inside Lucide)"),
    ("page", "Tailwind CSS v3.4.17 (https://tailwindcss.com), MIT License", "banner of the compiled Tailwind CSS"),
    ("about", "Copyright (c) Sindre Sorhus", "modern-normalize notice (Tailwind Preflight)"),
    ("about", "Copyright 2019 Google LLC", "Turbo colour map: Apache-2.0 copyright line (MARVIN 1.0, LP3b)"),
    ("page", "SPDX-License-Identifier: Apache-2.0", "Turbo table carries its Apache-2.0 header"),
]

# Check 5b (MARVIN 1.0, decision L4: the FreeSurfer data was removed): text that only FreeSurfer's colour
# table or its licence contain must not be in the page. (phrase, why it must be absent)
FORBIDDEN_PHRASES = [
    ("Left-Cerebral-White-Matter", "label name from FreeSurferColorLUT.txt (the built-in FreeSurfer table was removed)"),
    ("FS_LUT_SUBSET", "the built-in FreeSurfer label table (js/01g_fs_lut_subset.js was removed)"),
    ("FreeSurfer Software License Agreement", "FreeSurfer licence text (no FreeSurfer data left to license)"),
    # the old 256-entry tables were written as `fs_turbo: "30123b…"`; the alias `fs_turbo: ["turbo", ""]`
    # in js/02_luts.js (what a 5.0d settings key becomes) is allowed, so the opening quote is part of the phrase
    ('fs_turbo: "', "Freeview colour tables (replaced by Google's Turbo and Matplotlib's jet)"),
    ('fs_ge: "', "Freeview GE color table"),
]


def check_required_phrases(report, page_text, about_text):
    """Check 5: each phrase of REQUIRED_PHRASES is in the page (anywhere) or in the About tab."""
    # Phrases looked up "anywhere" are compared with the page's white space collapsed too.
    page_collapsed = collapse_spaces(page_text)
    for where, phrase, reason in REQUIRED_PHRASES:
        haystack = page_collapsed if where == "page" else about_text
        # The about text came through html.unescape(), so the phrase is compared as plain text.
        wanted = collapse_spaces(phrase)
        # When a reason is given, show it; otherwise only the phrase.
        suffix = f" ({reason})" if reason else ""
        report.check(wanted in haystack, f"{where} contains \"{phrase}\"{suffix}")
    # Check 5b: the FreeSurfer data is gone (MARVIN 1.0, L4).
    for phrase, reason in FORBIDDEN_PHRASES:
        report.check(phrase not in page_text, f"page does not contain \"{phrase}\" ({reason})")
    # The jsfive row must also point to the patch script, which is the record of the changes.
    report.check("jsfive_patch.py" in about_text, "About tab names src/jsfive_patch.py for the jsfive changes")


def check_banners(report, page_text):
    """Check 6: the licence banner of each vendored script is still in the page."""
    page_collapsed = collapse_spaces(page_text)
    for file_name in sorted(os.listdir(os.path.join(HERE, "vendor"))):
        if not file_name.endswith(".js"):
            continue
        banner = first_licence_banner(read_text_file(os.path.join(HERE, "vendor", file_name)))
        if banner is None:
            # No banner to keep; the notice row (checks 1 and 2) covers the file.
            print(f"INFO vendor/{file_name} has no licence banner of its own")
            continue
        report.check(banner in page_collapsed, f"page keeps the licence banner of vendor/{file_name}")


def parse_arguments():
    """Read --page and --notices from the command line and return them (argparse.Namespace)."""
    parser = argparse.ArgumentParser(
        description="Check that a built MARVIN page and THIRD_PARTY_NOTICES.md carry every required licence notice.",
        epilog="Exit status: 0 all pass, 1 a notice is missing, 2 an input file is missing.",
    )
    parser.add_argument("--page", default=os.path.join(HERE, "dist.html"), help="built page to check (default: src/dist.html)")
    parser.add_argument(
        "--notices",
        default=os.path.join(HERE, "THIRD_PARTY_NOTICES.md"),
        help="notices file to check (default: src/THIRD_PARTY_NOTICES.md, written by build.py)",
    )
    return parser.parse_args()


def main() -> None:
    """Run all checks on the page given by --page and exit with 0 (all pass) or 1 (a notice missing)."""
    arguments = parse_arguments()

    # Validate the inputs before reading them, so a wrong path gives a clear message and status 2.
    for path in (arguments.page, arguments.notices):
        if not os.path.isfile(path):
            print(f"check_licences: input file not found: {path}")
            sys.exit(2)

    page_text = read_text_file(arguments.page)
    notices_text = collapse_spaces(read_text_file(arguments.notices))
    about_text = extract_about_text(page_text)

    report = Report()
    report.check(about_text is not None, f"page has an About tab ({arguments.page})")
    if about_text is None:
        # Without the About tab nothing else can be checked.
        about_text = ""
    # DEBUG CHECK: len(about_text) is about 60,000 characters for the 5.0d page.

    check_vendor_files(report)
    check_rows(report, about_text)
    check_licence_texts(report, about_text, notices_text)
    check_spdx_headers(report, about_text)
    check_required_phrases(report, page_text, about_text)
    check_banners(report, page_text)

    # The last line is the summary that run_all_offline.sh copies into all_results_offline.txt.
    print(f"check_licences: {report.passes} pass, {report.fails} fail")
    sys.exit(0 if report.fails == 0 else 1)


# Run main() only when the file is executed as a script, not when it is imported.
if __name__ == "__main__":
    main()
