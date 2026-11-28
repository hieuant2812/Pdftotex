r"""Kiểm tra file ngân hàng câu hỏi dạng trondethi (\cauTN, \cauDS, \cauTLN).
Cấu trúc + nhất quán ID/mức + đáp án; và kiểm tra toán học bằng số học khoảng chính xác
cho các mệnh đề dạng tập con của R (khoảng, đoạn, nửa khoảng)."""
import re, sys, json
from fractions import Fraction as F
from collections import Counter, defaultdict

src = open(sys.argv[1], encoding="utf-8").read()
fname = sys.argv[1].rsplit("/", 1)[-1]

# ---------------- parser ngoặc cân bằng ----------------
def read_group(s, i, open_ch, close_ch):
    assert s[i] == open_ch, (s[i:i+30], open_ch)
    depth = 0; j = i
    while j < len(s):
        c = s[j]
        if c == "\\": j += 2; continue
        if c == open_ch: depth += 1
        elif c == close_ch:
            depth -= 1
            if depth == 0: return s[i+1:j], j+1
        j += 1
    raise ValueError("ngoặc không đóng")

def skip_ws(s, i):
    while i < len(s):
        if s[i].isspace(): i += 1
        elif s[i] == "%":
            while i < len(s) and s[i] != "\n": i += 1
        else: break
    return i

def parse_opts(t):
    out = {}; i = 0; key = "";
    parts = []; depth = 0; cur = ""
    for c in t:
        if c == "{": depth += 1
        if c == "}": depth -= 1
        if c == "," and depth == 0: parts.append(cur); cur = ""
        else: cur += c
    parts.append(cur)
    for p in parts:
        if "=" in p:
            k, v = p.split("=", 1); v = v.strip()
            if v.startswith("{") and v.endswith("}"): v = v[1:-1]
            out[k.strip()] = v
    return out

items = []
for m in re.finditer(r"\\cau(TN|DS|TLN)\b", src):
    kind = m.group(1); i = m.end(); line = src.count("\n", 0, m.start()) + 1
    i = skip_ws(src, i)
    opts = {}
    if src[i] == "[":
        # [ ... ] có thể chứa {} và ] bên trong ngoặc nhọn
        depth = 0; j = i
        while True:
            c = src[j]
            if c == "{": depth += 1
            elif c == "}": depth -= 1
            elif c == "]" and depth == 0: break
            j += 1
        opts = parse_opts(src[i+1:j]); i = j + 1
    args = []
    while True:
        k = skip_ws(src, i)
        if k < len(src) and src[k] == "{":
            g, i = read_group(src, k, "{", "}"); args.append(g)
        else: break
        if kind == "TN" and len(args) == 5: break
        if kind in ("DS", "TLN") and len(args) == 2: break
    items.append(dict(kind=kind, line=line, opts=opts, args=args))

issues = defaultdict(list)  # id -> list
def issue(it, sev, msg): issues[it["opts"].get("id", f"dòng {it['line']}")].append((sev, msg))

# ---------------- số học khoảng ----------------
INF = None
def num(t):
    t = t.strip().replace("{,}", ".").replace(",", ".")
    t = t.replace("\\dfrac", "\\frac")
    m = re.fullmatch(r"(-?)\\frac\{(-?\d+)\}\{(\d+)\}", t)
    if m: return F(int(m.group(2)), int(m.group(3))) * (-1 if m.group(1) else 1)
    if re.fullmatch(r"-?\d+(\.\d+)?", t): return F(t)
    if t in ("+\\infty", "\\infty"): return "+inf"
    if t == "-\\infty": return "-inf"
    raise ValueError(t)

class S:  # hợp các khoảng rời: list (a, a_closed, b, b_closed); a,b số hoặc ±inf
    def __init__(self, iv): self.iv = norm(iv)
    def __eq__(self, o): return self.iv == o.iv
    def __repr__(self): return " ∪ ".join(f"{'[' if ac else '('}{a};{b}{']' if bc else ')'}" for a, ac, b, bc in self.iv) or "∅"

def key(x): return F(-10**12) if x == "-inf" else F(10**12) if x == "+inf" else x
def norm(iv):
    iv = [t for t in iv if key(t[0]) < key(t[2]) or (t[0] == t[2] and t[1] and t[3])]
    iv.sort(key=lambda t: (key(t[0]), not t[1]))
    out = []
    for a, ac, b, bc in iv:
        if out:
            pa, pac, pb, pbc = out[-1]
            if key(a) < key(pb) or (a == pb and (ac or pbc)):
                if key(b) > key(pb) or (b == pb and bc): out[-1] = (pa, pac, b, bc if b != pb else (bc or pbc))
                continue
        out.append((a, ac, b, bc))
    return out
R = S([("-inf", False, "+inf", False)]); EMPTY = S([])
def complement(s):
    out = []; cur = ("-inf", False)
    for a, ac, b, bc in s.iv:
        out.append((cur[0], cur[1], a, not ac)); cur = (b, not bc)
    out.append((cur[0], cur[1], "+inf", False))
    return S(out)
def union(x, y): return S(x.iv + y.iv)
def inter(x, y): return complement(union(complement(x), complement(y)))
def minus(x, y): return inter(x, complement(y))
def int_count(s):
    n = 0
    for a, ac, b, bc in s.iv:
        if a == "-inf" or b == "+inf": return None  # vô số
        lo = int(-(-a // 1)) if True else 0
        import math
        lo = math.ceil(a); hi = math.floor(b)
        if lo == a and not ac: lo += 1
        if hi == b and not bc: hi -= 1
        if hi >= lo: n += hi - lo + 1
    return n
def int_sum(s):
    import math; tot = 0
    for a, ac, b, bc in s.iv:
        if a == "-inf" or b == "+inf": return None
        lo = math.ceil(a); hi = math.floor(b)
        if lo == a and not ac: lo += 1
        if hi == b and not bc: hi -= 1
        tot += sum(range(lo, hi + 1))
    return tot

def parse_set_literal(t):
    t = t.strip().rstrip(".").strip().strip("$").strip()
    if t in ("\\varnothing", "\\emptyset", "\\O"): return EMPTY
    if t == "\\mathbb{R}": return R
    parts = re.split(r"\\cup", t)
    iv = []
    for p in parts:
        p = p.strip()
        m = re.fullmatch(r"([\[\(])\s*(.+?)\s*;\s*(.+?)\s*([\]\)])", p)
        if not m:
            m2 = re.fullmatch(r"\\\{(.+)\\\}", p)
            if m2:
                for v in m2.group(1).split(";"): x = num(v); iv.append((x, True, x, True))
                continue
            raise ValueError(p)
        a, b = num(m.group(2)), num(m.group(3))
        iv.append((a, m.group(1) == "[", b, m.group(4) == "]"))
    return S(iv)

def eval_expr(e, env):
    e = e.strip().strip("$").strip()
    toks = re.findall(r"C_\{\\mathbb\{R\}\}|\\cap|\\cup|\\setminus|[A-Z]|\(|\)", e)
    if "".join(toks).replace(" ", "") != re.sub(r"\s|\\left|\\right", "", e).replace("C_{\\mathbb{R}}", "C_{\\mathbb{R}}"):
        raise ValueError("expr " + e)
    pos = 0
    def atom():
        nonlocal pos
        t = toks[pos]; pos += 1
        if t == "C_{\\mathbb{R}}": return complement(atom())
        if t == "(":
            v = expr(); assert toks[pos] == ")"; pos += 1; return v
        return env[t]
    def expr():
        nonlocal pos
        v = atom()
        while pos < len(toks) and toks[pos] in ("\\cap", "\\cup", "\\setminus"):
            op = toks[pos]; pos += 1; w = atom()
            v = inter(v, w) if op == "\\cap" else union(v, w) if op == "\\cup" else minus(v, w)
        return v
    v = expr(); assert pos == len(toks); return v

def env_from(stem):
    env = {}
    for m in re.finditer(r"\$([A-Z])\s*=\s*(.+?)\$", stem):
        try: env[m.group(1)] = parse_set_literal(m.group(2))
        except Exception: pass
    return env

def check_statement(stmt, env):
    """Trả về True/False nếu kiểm được, None nếu không phân tích được."""
    s = stmt.strip().rstrip(".")
    m = re.fullmatch(r"\$(.+?)\s*=\s*(.+)\$", s)
    if m:
        try: return eval_expr(m.group(1), env) == parse_set_literal(m.group(2))
        except Exception: return None
    m = re.fullmatch(r"\$(.+?)\$\s*chứa đúng\s*\$(\d+)\$\s*số nguyên", s)
    if m:
        try: return int_count(eval_expr(m.group(1), env)) == int(m.group(2))
        except Exception: return None
    return None

# ---------------- kiểm tra từng câu ----------------
ID_RE = re.compile(r"T(\d+)-C(\d+)-B(\d+)-D(\d+)-(NB|TH|VD|VDC)-(\d{3})")
ids = []; per_level = defaultdict(Counter); math_checked = 0; math_unparsed = []
for it in items:
    o, a, k = it["opts"], it["args"], it["kind"]
    for req in ("id", "muc", "loigiai"):
        if req not in o: issue(it, "Lỗi", f"thiếu tuỳ chọn {req}=")
    idv = o.get("id", ""); mm = ID_RE.fullmatch(idv)
    if not mm: issue(it, "Lỗi", f"ID sai định dạng: {idv}")
    else:
        ids.append(idv)
        if mm.group(5) != o.get("muc"): issue(it, "Lỗi", f"mức trong ID ({mm.group(5)}) khác muc={o.get('muc')}")
    per_level[o.get("muc")][k] += 1
    stem = a[0] if a else ""
    env = env_from(stem)
    if k == "TN":
        if len(a) != 5: issue(it, "Lỗi", f"\\cauTN cần 1 đề + 4 phương án, có {len(a)} nhóm"); continue
        opts = [x.strip() for x in a[1:]]
        if len(set(opts)) < 4: issue(it, "Lỗi", "có phương án trùng nhau")
        # đáp án đúng = phương án đầu: kiểm tra bằng số học khoảng nếu được
        q = re.search(r"Tập hợp \$(.+?)\$ là\s*$", stem.strip())
        cnt = re.search(r"Số các số nguyên thuộc tập hợp \$(.+?)\$ là", stem)
        try:
            if q and env:
                target = eval_expr(q.group(1), env)
                ok = [parse_set_literal(x) == target for x in opts]
                math_checked += 1
                if not ok[0]: issue(it, "Lỗi", f"phương án đầu ({opts[0]}) KHÔNG đúng; kết quả tính: {target}")
                if sum(ok) > 1: issue(it, "Lỗi", "có nhiều hơn một phương án đúng")
            elif cnt:
                expr = cnt.group(1)
                target = int_count(eval_expr(expr, env) if env and re.search(r"[A-Z]", expr) else parse_set_literal(expr))
                vals = [int(re.sub(r"[^\d-]", "", x)) for x in opts]
                math_checked += 1
                if vals[0] != target: issue(it, "Lỗi", f"phương án đầu ({vals[0]}) sai; đúng là {target}")
                if vals.count(target) > 1: issue(it, "Lỗi", "nhiều phương án bằng đáp án đúng")
            elif re.search(r"Tập hợp \$(.+?)\$ (bằng tập hợp nào|được viết)", stem):
                math_unparsed.append(idv)
            else:
                math_unparsed.append(idv)
        except Exception as e:
            math_unparsed.append(idv)
        if opts[0].strip("$. ") and opts[0].strip(". ").strip("$") not in o.get("loigiai", "") and not re.search(r"\d", opts[0]):
            pass
    elif k == "DS":
        if len(a) != 2: issue(it, "Lỗi", "\\cauDS cần {đề}{các ý}"); continue
        ys = re.findall(r"\\y\{((?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*)\}\{([ds])\}", a[1])
        if len(ys) != 4: issue(it, "Lỗi", f"\\cauDS cần đúng 4 ý \\y{{..}}{{d|s}}, có {len(ys)}")
        if "\\y" in a[1] and len(re.findall(r"\\y\b", a[1])) != len(ys): issue(it, "Lỗi", "có \\y không đúng mẫu \\y{nội dung}{d|s}")
        lg = re.findall(r"([a-d])\)\s*(Đúng|Sai)", o.get("loigiai", ""))
        flags = ["d" if f == "Đúng" else "s" for _, f in lg]
        if len(lg) == 4 and flags != [f for _, f in ys]: issue(it, "Lỗi", f"kết luận trong lời giải ({''.join(flags)}) khác đáp án các ý ({''.join(f for _, f in ys)})")
        if len(lg) != 4: issue(it, "Cảnh báo", "lời giải không kết luận đủ a) b) c) d)")
        for idx, (stmt, f) in enumerate(ys):
            r = check_statement(stmt, env)
            if r is None: math_unparsed.append(f"{idv} ý {'abcd'[idx]}")
            else:
                math_checked += 1
                if r != (f == "d"): issue(it, "Lỗi", f"ý {'abcd'[idx]} đánh dấu {'Đúng' if f=='d' else 'Sai'} nhưng tính ra {'Đúng' if r else 'Sai'}: {stmt.strip()}")
        if all(f == "d" for _, f in ys) or all(f == "s" for _, f in ys): issue(it, "Ghi chú", "cả 4 ý cùng Đúng hoặc cùng Sai")
    elif k == "TLN":
        if len(a) != 2: issue(it, "Lỗi", "\\cauTLN cần {đề}{đáp án}"); continue
        ans = a[1].strip()
        if not re.fullmatch(r"-?\d+([.,]\d+)?", ans): issue(it, "Cảnh báo", f"đáp án TLN không phải số: {ans}")
        elif len(ans) > 4: issue(it, "Cảnh báo", f"đáp án '{ans}' dài hơn 4 ký tự (phiếu TLN thường tối đa 4 ô)")
        cnt = re.search(r"Có bao nhiêu số nguyên thuộc tập hợp \$(.+?)\$\?", stem)
        sm = re.search(r"Tính tổng tất cả các số nguyên thuộc tập hợp \$(.+?)\$", stem)
        try:
            if cnt:
                v = int_count(eval_expr(cnt.group(1), env) if re.search(r"[A-Z]", cnt.group(1)) else parse_set_literal(cnt.group(1)))
                math_checked += 1
                if str(v) != ans: issue(it, "Lỗi", f"đáp án {ans} sai; tính ra {v}")
            elif sm:
                v = int_sum(eval_expr(sm.group(1), env)); math_checked += 1
                if str(v) != ans: issue(it, "Lỗi", f"đáp án {ans} sai; tính ra {v}")
            else: math_unparsed.append(idv)
        except Exception: math_unparsed.append(idv)

# ---------------- kiểm tra toàn file ----------------
glob = []
dup = [i for i, c in Counter(ids).items() if c > 1]
if dup: glob.append(("Lỗi", f"ID trùng: {dup}"))
nums = sorted(int(ID_RE.fullmatch(i).group(6)) for i in ids)
if nums != list(range(1, len(nums) + 1)): glob.append(("Lỗi", "số thứ tự ID không liên tục"))
prefixes = Counter(i.rsplit("-", 2)[0] for i in ids)
if len(prefixes) > 1: glob.append(("Lỗi", f"tiền tố ID không thống nhất: {dict(prefixes)}"))
stems = Counter(re.sub(r"\s+", " ", it["args"][0]) for it in items if it["args"])
dups = [s[:80] for s, c in stems.items() if c > 1]

print(json.dumps({
    "file": fname, "total": len(items), "kinds": Counter(it["kind"] for it in items),
    "per_level": {k: dict(v) for k, v in per_level.items()},
    "math_checked": math_checked, "math_unparsed": len(math_unparsed), "unparsed_examples": math_unparsed[:15],
    "global": glob, "dup_stems": dups,
    "issues": {k: v for k, v in issues.items()},
}, ensure_ascii=False, indent=1, default=str))
