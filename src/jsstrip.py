"""Blank out JS comments, string literals, regex literals and template-literal text.

Code inside template ${...} expressions is kept, so calls made there are still seen.
Used by build.py for the "called but defined nowhere" check. Line breaks are kept.
"""

REGEX_BEFORE = set("(,=:[!&|?{};+-*%<>~^")


def strip(src):
    out = []
    n = len(src)
    i = 0
    depth = [0]  # brace depth; a new entry per open ${ ... }
    in_tpl = [False]  # whether the enclosing context is template text
    prev = ""

    def blank(s):
        return "".join("\n" if ch == "\n" else " " for ch in s)

    mode = ["code"]  # stack: "code" | "tpl"
    while i < n:
        if mode[-1] == "tpl":
            c = src[i]
            if c == "\\":
                out.append("  ")
                i += 2
                continue
            if c == "`":
                out.append('"')
                mode.pop()
                depth.pop()
                i += 1
                prev = '"'
                continue
            if src.startswith("${", i):
                out.append("  ")
                mode.append("code")
                depth.append(0)
                i += 2
                prev = "("
                continue
            out.append("\n" if c == "\n" else " ")
            i += 1
            continue
        c = src[i]
        if c == "}" and len(mode) > 1 and depth[-1] == 0:
            # end of a ${...} expression: back to template text
            out.append(" ")
            mode.pop()
            depth.pop()
            i += 1
            continue
        if c == "{":
            depth[-1] += 1
        elif c == "}":
            depth[-1] -= 1
        if src.startswith("//", i):
            j = src.find("\n", i)
            j = n if j < 0 else j
            out.append(blank(src[i:j]))
            i = j
            continue
        if src.startswith("/*", i):
            j = src.find("*/", i + 2)
            j = n if j < 0 else j + 2
            out.append(blank(src[i:j]))
            i = j
            continue
        if c in "'\"":
            j = i + 1
            while j < n and src[j] != c and src[j] != "\n":
                j += 2 if src[j] == "\\" else 1
            out.append('"' + blank(src[i + 1 : j]) + '"')
            i = j + 1
            prev = '"'
            continue
        if c == "`":
            out.append('"')
            mode.append("tpl")
            depth.append(0)
            i += 1
            continue
        if c == "/" and (prev == "" or prev in REGEX_BEFORE):
            j = i + 1
            cls = False
            while j < n and src[j] != "\n":
                ch = src[j]
                if ch == "\\":
                    j += 2
                    continue
                if ch == "[":
                    cls = True
                elif ch == "]":
                    cls = False
                elif ch == "/" and not cls:
                    break
                j += 1
            j += 1
            while j < n and src[j].isalpha():
                j += 1
            out.append(blank(src[i:j]))
            i = j
            prev = "a"
            continue
        out.append(c)
        if not c.isspace():
            prev = "a" if (c.isalnum() or c in "_$") else c
            # keywords after which a regex may follow
            if c.isalpha():
                k = i
                while k > 0 and (src[k - 1].isalnum() or src[k - 1] in "_$"):
                    k -= 1
                word = src[k : i + 1]
                if word in ("return", "typeof", "case", "of", "in", "do", "else", "throw", "yield", "await"):
                    if i + 1 < n and not (src[i + 1].isalnum() or src[i + 1] in "_$"):
                        prev = "("
        i += 1
    return "".join(out)
