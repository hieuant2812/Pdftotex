"""Kiểm tra toán độc lập bằng SymPy (Phase 3).

Đọc JSON từ stdin: [{"id": "...", "spec": "loai=nghiem; pt=10^(1-5*x)=1000000; bien=x; dapan=-1"}, ...]
Ghi JSON ra stdout: [{"id": "...", "status": "passed|failed|inconclusive", "computed": "...", "expected": "...", "message": "..."}]

AN TOÀN: không dùng eval / sympify / parse_expr (đều chạy eval). Biểu thức được đọc bằng bộ phân tích riêng
chỉ cho phép số, biến một chữ cái, hằng (pi, e, oo), các hàm trong danh sách trắng và các phép toán.
Mỗi câu có giới hạn thời gian; lỗi hay quá giờ đều trả "inconclusive" (không bao giờ báo đạt khi chưa kiểm được).

Các loại kiểm tra (khóa loai=):
  nghiem     pt=<vế trái>=<vế phải>; bien=x; dapan=<giá trị, cách nhau bởi dấu phẩy> | rong
  bpt        bpt=<vế trái><|>|<=|>=<vế phải>; bien=x; dapan=<tập dạng (2;+oo) hoặc (-oo;1)U[3;5]>
  giatri     bt=<biểu thức>; dapan=<số hoặc biểu thức>
  dongnhat   vt=<..>; vp=<..>; duong=a,x,y (các biến dương, tùy chọn); dapan=dung|sai
  tap        bt=<biểu thức tập: & giao, | hợp, \\ hiệu, C(..) phần bù trong R>; dapan=<tập>
  demnguyen  bt=<biểu thức tập>; dapan=<số nguyên>   (đếm số nguyên thuộc tập)
"""
import json
import re
import signal
import sys

import sympy as sp

LETTERS = set("abcdefghijklmnopqrstuvwxyz")
FUNCS = {
    "sqrt": lambda *a: sp.sqrt(a[0]) if len(a) == 1 else sp.root(a[0], a[1]),
    "ln": lambda x: sp.log(x),
    "log": lambda b, x=None: sp.log(b, 10) if x is None else sp.log(x, b),  # log(x) = log10; log(cơ số, x)
    "exp": sp.exp, "sin": sp.sin, "cos": sp.cos, "tan": sp.tan, "cot": sp.cot, "abs": sp.Abs,
    "C": lambda s: sp.Complement(sp.S.Reals, s),
    # tổ hợp – chỉnh hợp – giai thừa (Math Toolkit)
    "binom": lambda n, k: sp.binomial(n, k), "perm": lambda n, k: sp.ff(n, k), "fact": lambda n: sp.factorial(n),
}


class SpecError(Exception):
    pass


TOKEN_RE = re.compile(r"\s*(?:(\d+(?:\.\d+)?)|(\+oo|-oo|oo)|([A-Za-z]+)|(<=|>=|[-+*/^(),;\[\]{}<>=&|\\U]))")


def tokenize(s):
    s = s.replace("−", "-").replace("∞", "oo").replace("≤", "<=").replace("≥", ">=").replace("∩", "&").replace("∪", "|")
    out, i = [], 0
    while i < len(s):
        if s[i].isspace():
            i += 1
            continue
        m = TOKEN_RE.match(s, i)
        if not m or m.end() == i:
            raise SpecError(f"ký tự không hợp lệ: {s[i:i+10]!r}")
        num, inf, name, op = m.groups()
        if num:
            out.append(("num", num))
        elif inf:
            # "+oo" chỉ là vô cực khi đứng sau dấu ; hoặc ( — trường hợp "x+oo" không hợp lệ trong đề phổ thông.
            out.append(("inf", inf))
        elif name:
            if name == "U":
                out.append(("op", "|"))
            else:
                out.append(("name", name))
        else:
            out.append(("op", op))
        i = m.end()
    return out


class Parser:
    def __init__(self, text, allow_sets=False):
        self.t = tokenize(text)
        self.p = 0
        self.sets = allow_sets

    def peek(self, k=0):
        return self.t[self.p + k] if self.p + k < len(self.t) else (None, None)

    def take(self, val=None):
        tok = self.peek()
        if tok[0] is None or (val is not None and tok[1] != val):
            raise SpecError(f"cần {val!r}, gặp {tok[1]!r}")
        self.p += 1
        return tok

    def done(self):
        if self.p != len(self.t):
            raise SpecError(f"thừa ký hiệu: {self.t[self.p][1]!r}")

    # biểu thức tập: hợp/hiệu thấp hơn giao
    def set_expr(self):
        v = self.set_term()
        while self.peek()[1] in ("|", "\\"):
            op = self.take()[1]
            w = self.set_term()
            v = sp.Union(v, w) if op == "|" else sp.Complement(v, w)
        return v

    def set_term(self):
        v = self.set_atom()
        while self.peek()[1] == "&":
            self.take()
            v = sp.Intersection(v, self.set_atom())
        return v

    def set_atom(self):
        kind, val = self.peek()
        if val == "{":
            self.take()
            items = [self.expr()]
            while self.peek()[1] in (";", ","):
                self.take()
                items.append(self.expr())
            self.take("}")
            return sp.FiniteSet(*items)
        if val in ("(", "["):
            # khoảng nếu có dấu ; ở cấp ngoài, ngược lại là nhóm biểu thức tập
            if self._is_interval():
                return self.interval()
            self.take("(")
            v = self.set_expr()
            self.take(")")
            return v
        if kind == "name" and val == "R":
            self.take()
            return sp.S.Reals
        if kind == "name" and val in ("rong", "empty"):
            self.take()
            return sp.S.EmptySet
        if kind == "name" and val == "C":
            self.take()
            self.take("(")
            v = self.set_expr()
            self.take(")")
            return sp.Complement(sp.S.Reals, v)
        raise SpecError(f"cần một tập, gặp {val!r}")

    def _is_interval(self):
        depth, j = 0, self.p
        while j < len(self.t):
            v = self.t[j][1]
            if v in ("(", "[", "{"):
                depth += 1
            elif v in (")", "]", "}"):
                depth -= 1
                if depth == 0:
                    return False
            elif v == ";" and depth == 1:
                return True
            j += 1
        return False

    def interval(self):
        left = self.take()[1]
        a = self.bound()
        self.take(";")
        b = self.bound()
        right = self.take()[1]
        if right not in (")", "]"):
            raise SpecError("khoảng phải đóng bằng ) hoặc ]")
        return sp.Interval(a, b, left_open=(left == "("), right_open=(right == ")"))

    def bound(self):
        kind, val = self.peek()
        if kind == "inf":
            self.take()
            return -sp.oo if val.startswith("-") else sp.oo
        return self.expr()

    # biểu thức số
    def expr(self):
        v = self.term()
        while self.peek()[1] in ("+", "-"):
            op = self.take()[1]
            w = self.term()
            v = v + w if op == "+" else v - w
        return v

    def term(self):
        v = self.unary()
        while self.peek()[1] in ("*", "/"):
            op = self.take()[1]
            w = self.unary()
            v = v * w if op == "*" else v / w
        return v

    def unary(self):
        if self.peek()[1] == "-":
            self.take()
            return -self.unary()
        if self.peek()[1] == "+":
            self.take()
            return self.unary()
        return self.power()

    def power(self):
        base = self.atom()
        if self.peek()[1] == "^":
            self.take()
            return base ** self.unary()  # lũy thừa kết hợp phải
        return base

    def atom(self):
        kind, val = self.take()
        if kind == "num":
            return sp.Rational(val) if "." in val else sp.Integer(val)
        if kind == "inf":
            return -sp.oo if val.startswith("-") else sp.oo
        if kind == "name":
            if val in FUNCS and self.peek()[1] == "(":
                self.take("(")
                args = [self.expr()]
                while self.peek()[1] == ",":
                    self.take()
                    args.append(self.expr())
                self.take(")")
                return FUNCS[val](*args)
            if val == "pi":
                return sp.pi
            if val == "e":
                return sp.E
            if len(val) == 1 and val in LETTERS:
                return sp.Symbol(val, real=True)
            raise SpecError(f"tên không được phép: {val!r}")
        if val == "(":
            v = self.expr()
            self.take(")")
            return v
        raise SpecError(f"không đọc được {val!r}")


def num_expr(text):
    p = Parser(text)
    v = p.expr()
    p.done()
    return v


def set_expr(text):
    p = Parser(text, allow_sets=True)
    v = p.set_expr()
    p.done()
    return v


def parse_spec(spec):
    out = {}
    for part in spec.split(";;") if ";;" in spec else split_spec(spec):
        if not part.strip():
            continue
        if "=" not in part:
            raise SpecError(f"thiếu dấu = ở {part!r}")
        k, v = part.split("=", 1)
        out[k.strip()] = v.strip()
    return out


def split_spec(spec):
    """Tách theo '; key=' (dấu ; trong khoảng [a;b] không tách)."""
    return re.split(r";\s*(?=[a-z]+\s*=)", spec)


def same_set(a, b):
    return sp.simplify(sp.SymmetricDifference(a, b)) == sp.S.EmptySet or a == b


def check(spec_text):
    s = parse_spec(spec_text)
    kind = s.get("loai")
    if kind == "nghiem":
        lhs, rhs = s["pt"].split("=", 1)
        x = sp.Symbol(s.get("bien", "x"), real=True)
        sol = sp.solveset(sp.Eq(num_expr(lhs), num_expr(rhs)), x, domain=sp.S.Reals)
        exp = sp.S.EmptySet if s["dapan"].strip() in ("rong", "∅") else sp.FiniteSet(*[num_expr(v) for v in s["dapan"].split(",")])
        if isinstance(sol, sp.ConditionSet):
            return "inconclusive", str(sol), str(exp), "SymPy không giải được phương trình"
        return ("passed" if same_set(sol, exp) else "failed"), str(sol), str(exp), ""
    if kind == "bpt":
        m = re.match(r"(.+?)(<=|>=|<|>)(.+)", s["bpt"])
        if not m:
            raise SpecError("bpt cần dấu <, >, <= hoặc >=")
        x = sp.Symbol(s.get("bien", "x"), real=True)
        ops = {"<": sp.Lt, ">": sp.Gt, "<=": sp.Le, ">=": sp.Ge}
        sol = sp.solveset(ops[m.group(2)](num_expr(m.group(1)), num_expr(m.group(3))), x, domain=sp.S.Reals)
        exp = set_expr(s["dapan"])
        if isinstance(sol, sp.ConditionSet):
            return "inconclusive", str(sol), str(exp), "SymPy không giải được bất phương trình"
        return ("passed" if same_set(sol, exp) else "failed"), str(sol), str(exp), ""
    if kind == "giatri":
        got, exp = num_expr(s["bt"]), num_expr(s["dapan"])
        diff = sp.simplify(got - exp)
        if diff == 0:
            return "passed", str(sp.nsimplify(got)), str(exp), ""
        syms = sorted(diff.free_symbols, key=str)
        if not syms:
            try:
                ok = abs(float(sp.N(diff, 30))) < 1e-9
            except (TypeError, ValueError):
                return "inconclusive", str(got), str(exp), "không so sánh được"
            return ("passed" if ok else "failed"), str(sp.N(got, 12)), str(exp), ""
        # Có biến: thử tại nhiều điểm dương (tránh 1 cho cơ số log).
        points = [sp.Rational(3, 2), sp.Rational(5, 3), sp.Integer(2), sp.Rational(7, 2), sp.Integer(5)]
        try:
            vals = [abs(float(sp.N(diff.subs({v: points[(k + j) % 5] + k for k, v in enumerate(syms)}), 30))) for j in range(4)]
        except (TypeError, ValueError):
            return "inconclusive", str(got), str(exp), "không tính được giá trị số"
        if all(v < 1e-9 for v in vals):
            return "passed", str(got), str(exp), "khớp tại 4 điểm thử (kiểm bằng số)"
        return "failed", str(got), str(exp), "khác nhau tại điểm thử"
    if kind == "dongnhat":
        pos = {v.strip() for v in s.get("duong", "").split(",") if v.strip()}
        subs = {sp.Symbol(v, real=True): sp.Symbol(v, positive=True) for v in pos}
        diff = sp.simplify(sp.expand_log((num_expr(s["vt"]) - num_expr(s["vp"])).subs(subs), force=False))
        claim = s["dapan"].strip().lower()
        if claim not in ("dung", "sai"):
            raise SpecError("dongnhat: dapan=dung hoặc sai")
        if diff == 0:
            truth = True
        else:
            # Thử số ngẫu nhiên dương: khác 0 rõ ràng thì là sai.
            syms = sorted(diff.free_symbols, key=str)
            vals = [diff.subs({v: sp.Rational(k + 2, 3) for k, v in enumerate(syms)})]
            vals.append(diff.subs({v: sp.Rational(7 * k + 5, 2) for k, v in enumerate(syms)}))
            try:
                nonzero = any(abs(float(sp.N(v))) > 1e-9 for v in vals)
            except (TypeError, ValueError):
                return "inconclusive", str(diff), claim, "không xác định được"
            if not nonzero:
                return "inconclusive", str(diff), claim, "không chứng minh được đẳng thức"
            truth = False
        return ("passed" if truth == (claim == "dung") else "failed"), ("đúng" if truth else "sai"), claim, ""
    if kind == "tap":
        got, exp = set_expr(s["bt"]), set_expr(s["dapan"])
        return ("passed" if same_set(got, exp) else "failed"), str(got), str(exp), ""
    if kind == "demnguyen":
        got = set_expr(s["bt"])
        inter = sp.Intersection(got, sp.S.Integers)
        if isinstance(inter, sp.Range) and inter.size.is_finite:
            n = int(inter.size)
        elif isinstance(inter, sp.FiniteSet):
            n = len(inter)
        elif isinstance(inter, sp.Union) and all(isinstance(a, (sp.Range, sp.FiniteSet)) and a.is_finite_set for a in inter.args):
            n = sum(int(a.size) if isinstance(a, sp.Range) else len(a) for a in inter.args)
        else:
            return "inconclusive", str(inter), s["dapan"], "tập vô hạn hoặc không liệt kê được"
        return ("passed" if n == int(s["dapan"]) else "failed"), str(n), s["dapan"], ""
    raise SpecError(f"loai={kind!r} chưa hỗ trợ")


# ---------------------------------------------------------------------------------------------- phân tích hàm số
# Dùng cho TikZ Studio (Phase 4): bảng biến thiên, bảng xét dấu, đồ thị. Mọi số liệu do SymPy tính, không do AI.

def tex(v):
    if v == sp.oo:
        return "+\\infty"
    if v == -sp.oo:
        return "-\\infty"
    return sp.latex(sp.nsimplify(v) if v.is_number and not v.is_Rational and abs(float(v) - round(float(v), 9)) < 1e-12 else v)


def num(v):
    if v == sp.oo:
        return 1e308
    if v == -sp.oo:
        return -1e308
    try:
        return float(sp.N(v, 15))
    except (TypeError, ValueError):
        return None


PGF_FUNCS = {sp.exp: "exp", sp.sin: "sin", sp.cos: "cos", sp.tan: "tan", sp.Abs: "abs"}


def pgf(e):
    """Biểu thức SymPy → cú pháp pgfplots (lượng giác theo radian: trig format plots=rad)."""
    if e.is_Symbol:
        return "(\\x)"
    if e == sp.pi:
        return "pi"
    if e == sp.E:
        return "e"
    if e.is_Integer:
        return f"({int(e)})"
    if e.is_Rational:
        return f"({e.p}/{e.q})"
    if e.is_Float:
        return f"({float(e)})"
    if e.is_Add:
        return "(" + "+".join(pgf(a) for a in e.args) + ")"
    if e.is_Mul:
        return "(" + "*".join(pgf(a) for a in e.args) + ")"
    if e.is_Pow:
        b, x = e.args
        if x == sp.Rational(1, 2):
            return f"sqrt({pgf(b)})"
        if x == -1:
            return f"(1/{pgf(b)})"
        if x.is_Rational and x.q == 3:
            # căn bậc ba của số âm: pgf không tính được (-8)^(1/3)
            return f"(sign({pgf(b)})*abs({pgf(b)})^({x.p}/3))"
        return f"({pgf(b)}^{pgf(x)})"
    if isinstance(e, sp.log):
        if len(e.args) == 1:
            return f"ln({pgf(e.args[0])})"
    for f, name in PGF_FUNCS.items():
        if isinstance(e, f):
            return f"{name}({pgf(e.args[0])})"
    raise SpecError(f"chưa vẽ được hàm {type(e).__name__}")


def sign_at(expr, x, v):
    try:
        val = complex(sp.N(expr.subs(x, v), 20))
    except (TypeError, ValueError):
        return None
    if abs(val.imag) > 1e-9:
        return None
    if abs(val.real) < 1e-12:
        return "0"
    return "+" if val.real > 0 else "-"


def mid_points(pts, lo_inf, hi_inf):
    """Điểm thử giữa các điểm đặc biệt (kể cả hai đầu vô cực)."""
    out = []
    nums = [num(p) for p in pts]
    for i in range(len(pts) - 1):
        a, b = nums[i], nums[i + 1]
        if a <= -1e300:
            out.append(sp.nsimplify(b - 1) if b < 1e300 else sp.Integer(0))
        elif b >= 1e300:
            out.append(sp.nsimplify(a + 1))
        else:
            out.append(sp.nsimplify((a + b) / 2))
    return out


def real_points(sol_set, dom=None):
    if isinstance(sol_set, sp.ConditionSet):
        raise SpecError("SymPy không giải được để tìm điểm đặc biệt")
    if sol_set.is_empty:
        return []
    if isinstance(sol_set, sp.FiniteSet):
        pts = [p for p in sol_set if p.is_real]
    elif isinstance(sol_set, sp.Union) and all(isinstance(a, sp.FiniteSet) for a in sol_set.args):
        pts = [p for a in sol_set.args for p in a if p.is_real]
    else:
        raise SpecError("tập điểm đặc biệt vô hạn (ví dụ hàm lượng giác): hãy giới hạn miền vẽ")
    if dom is not None:
        pts = [p for p in pts if dom.contains(p) == sp.true]
    return sorted(set(pts), key=lambda p: num(p))


def analyze_function(a):
    x = sp.Symbol(a.get("var", "x"), real=True)
    f = num_expr(a["expr"]).subs(sp.Symbol("x", real=True), x)
    if f.free_symbols - {x}:
        raise SpecError("biểu thức chỉ được có một biến")
    lo = num_expr(a["xmin"]) if a.get("xmin") not in (None, "") else -sp.oo
    hi = num_expr(a["xmax"]) if a.get("xmax") not in (None, "") else sp.oo
    window = sp.Interval(lo, hi)
    dom = sp.calculus.util.continuous_domain(f, x, sp.S.Reals).intersect(window)
    # Bảng chỉ hỗ trợ miền là một khoảng hoặc ℝ bỏ đi hữu hạn điểm
    pieces = list(dom.args) if isinstance(dom, sp.Union) else [dom]
    if not pieces or any(not isinstance(p, sp.Interval) for p in pieces):
        raise SpecError(f"miền xác định {dom} chưa hỗ trợ")
    for i in range(len(pieces) - 1):
        if pieces[i].end != pieces[i + 1].start:
            raise SpecError("miền xác định có khoảng trống (ví dụ căn bậc hai): giáo viên nhập bảng thủ công")
    d = sp.simplify(sp.diff(f, x))
    inner = sp.Union(*[sp.Interval.open(p.start, p.end) for p in pieces])
    crit = real_points(sp.solveset(sp.Eq(sp.numer(sp.together(d)), 0), x, inner), inner)
    # f' không xác định nhưng f xác định (|x|, căn bậc ba)
    dcrit = [p for p in real_points(sp.solveset(sp.Eq(sp.denom(sp.together(d)), 0), x, window), dom) if dom.contains(p) == sp.true]
    bounds = sorted({p for pc in pieces for p in (pc.start, pc.end) if p.is_finite}, key=num)
    pts = sorted(set(crit) | set(dcrit) | set(bounds), key=num)
    left_inf = pieces[0].start == -sp.oo
    right_inf = pieces[-1].end == sp.oo
    xs = ([-sp.oo] if left_inf else []) + pts + ([sp.oo] if right_inf else [])
    if len(xs) > 12:
        raise SpecError("quá nhiều điểm đặc biệt (trên 12): thu hẹp miền")
    tests = mid_points(xs, left_inf, right_inf)
    signs = []
    for t in tests:
        sg = sign_at(d, x, t)
        if sg in (None, "0"):
            raise SpecError("không xác định được dấu đạo hàm trên một khoảng")
        signs.append(sg)
    cols = []
    for i, p in enumerate(xs):
        c = {"x": tex(p), "xn": num(p)}
        if p in (sp.oo, -sp.oo):
            lim = sp.limit(f, x, p)
            c.update(kind="end", value=tex(lim), valuen=num(lim))
        elif dom.contains(p) == sp.true:
            v = sp.simplify(f.subs(x, p))
            c.update(kind="point", value=tex(v), valuen=num(v), dmark="0" if p in crit else "||" if p in dcrit else "")
        else:
            c["kind"] = "bar"
            if i > 0:
                l = sp.limit(f, x, p, "-")
                c.update(left=tex(l), leftn=num(l))
            if i < len(xs) - 1:
                r = sp.limit(f, x, p, "+")
                c.update(right=tex(r), rightn=num(r))
        cols.append(c)
    # Tiệm cận
    vert = [tex(c_) for c_, col in zip(xs, cols) if col["kind"] == "bar" and (abs(col.get("leftn") or 0) >= 1e300 or abs(col.get("rightn") or 0) >= 1e300)]
    vertn = [num(c_) for c_, col in zip(xs, cols) if col["kind"] == "bar" and (abs(col.get("leftn") or 0) >= 1e300 or abs(col.get("rightn") or 0) >= 1e300)]
    horiz, oblique = [], []
    for inf in ([sp.oo] if right_inf else []) + ([-sp.oo] if left_inf else []):
        L = sp.limit(f, x, inf)
        if L.is_finite:
            if tex(L) not in [h["y"] for h in horiz]:
                horiz.append({"y": tex(L), "yn": num(L)})
        else:
            k = sp.limit(f / x, x, inf)
            if k.is_finite and k != 0:
                b = sp.limit(f - k * x, x, inf)
                if b.is_finite:
                    item = {"k": tex(k), "b": tex(b), "kn": num(k), "bn": num(b), "latex": sp.latex(k * x + b)}
                    if item not in oblique:
                        oblique.append(item)
    # Điểm đặc biệt để vẽ
    special = []
    for p in crit:
        v = sp.simplify(f.subs(x, p))
        special.append({"x": tex(p), "y": tex(v), "xn": num(p), "yn": num(v), "kind": "cuc_tri"})
    if dom.contains(0) == sp.true:
        v = sp.simplify(f.subs(x, 0))
        special.append({"x": "0", "y": tex(v), "xn": 0.0, "yn": num(v), "kind": "giao_Oy"})
    try:
        for p in real_points(sp.solveset(sp.Eq(f, 0), x, dom), dom)[:6]:
            special.append({"x": tex(p), "y": "0", "xn": num(p), "yn": 0.0, "kind": "giao_Ox"})
    except SpecError:
        pass
    return {
        "expr": sp.latex(f), "derivative": sp.latex(d), "domain": sp.latex(dom),
        "cols": cols, "signs": signs, "asymptotes": {"vertical": vert, "verticaln": vertn, "horizontal": horiz, "oblique": oblique},
        "pgf": pgf(f), "special": special,
    }


def analyze_sign(a):
    x = sp.Symbol("x", real=True)
    g = num_expr(a["expr"])
    if g.free_symbols - {x}:
        raise SpecError("biểu thức chỉ được có biến x")
    g = sp.together(g)
    numer, denom = sp.numer(g), sp.denom(g)
    zeros = real_points(sp.solveset(sp.Eq(numer, 0), x, sp.S.Reals))
    poles = real_points(sp.solveset(sp.Eq(denom, 0), x, sp.S.Reals))
    dom = sp.calculus.util.continuous_domain(g, x, sp.S.Reals)
    if isinstance(dom, sp.Union) and any(not isinstance(p, sp.Interval) for p in dom.args):
        raise SpecError("miền xác định chưa hỗ trợ")
    pts = sorted(set(zeros) | set(poles), key=num)
    if len(pts) > 10:
        raise SpecError("quá nhiều điểm (trên 10)")
    xs = [-sp.oo] + pts + [sp.oo]
    tests = mid_points(xs, True, True)

    def row(expr, label):
        at = []
        for p in xs:
            if p in (sp.oo, -sp.oo):
                at.append("")
            elif p in poles and sp.simplify(sp.denom(sp.together(expr)).subs(x, p)) == 0:
                at.append("||")
            elif sp.simplify(sp.numer(sp.together(expr)).subs(x, p)) == 0:
                at.append("0")
            else:
                at.append("")
        between = []
        for t in tests:
            sg = sign_at(expr, x, t)
            if sg in (None, "0"):
                raise SpecError(f"không xác định được dấu của {label}")
            between.append(sg)
        return {"label": label, "at": at, "between": between}

    rows = []
    factors = [f for f, _ in sp.factor_list(numer)[1]] + [f for f, _ in sp.factor_list(denom)[1]]
    nonconst = [f for f in factors if f.has(x)]
    if a.get("factors") and 1 < len(nonconst) <= 4:
        fl = sp.factor_list(numer)[1] + [(f, -e) for f, e in sp.factor_list(denom)[1]]
        for f, e in fl:
            if f.has(x):
                expr = f ** abs(e) if e > 0 else 1 / f ** abs(e)
                rows.append(row(expr, sp.latex(f ** abs(e))))
    rows.append(row(g, "f(x)"))
    return {"expr": sp.latex(g), "cols": [{"x": tex(p), "xn": num(p)} for p in xs], "rows": rows}


# ------------------------------------------------------------------ Math Toolkit
REL_RE = re.compile(r"(<=|>=|<|>|=)")


def fmt_set(s):
    """Tập nghiệm theo cách viết ở trường phổ thông Việt Nam: (a;b), [a;+\\infty), \\{1;2\\}, \\varnothing."""
    if s.is_empty:
        return r"\varnothing"
    if s == sp.S.Reals:
        return r"\mathbb{R}"
    if isinstance(s, sp.FiniteSet):
        pts = sorted(s, key=lambda v: num(v) if v.is_real else 0)
        return r"\left\{" + "; ".join(sp.latex(p) for p in pts) + r"\right\}"
    if isinstance(s, sp.Interval):
        lo = "-\\infty" if s.start == -sp.oo else sp.latex(s.start)
        hi = "+\\infty" if s.end == sp.oo else sp.latex(s.end)
        return ("(" if s.left_open else "[") + f"{lo}; {hi}" + (")" if s.right_open else "]")
    if isinstance(s, sp.Union):
        return r" \cup ".join(fmt_set(a) for a in s.args)
    if isinstance(s, sp.Complement) and s.args[0] == sp.S.Reals and isinstance(s.args[1], sp.FiniteSet):
        return r"\mathbb{R}\setminus " + fmt_set(s.args[1])
    return sp.latex(s)


def approx(v):
    try:
        if v.is_number and v.is_finite:
            f = sp.N(v, 12)
            if f.is_real:
                r = float(f)
                return f"{r:.10g}"
    except (TypeError, ValueError):
        pass
    return None


def toolkit(a):
    op = a.get("op")
    var = a.get("var") or "x"
    if not (len(var) == 1 and var in LETTERS):
        raise SpecError("biến phải là một chữ cái")
    x = sp.Symbol(var, real=True)
    text = a.get("expr", "")
    if not text.strip():
        raise SpecError("chưa nhập biểu thức")
    if op == "solve":
        parts = REL_RE.split(text)
        if len(parts) != 3:
            raise SpecError("nhập đúng một dấu =, <, >, <= hoặc >=")
        lhs, rel, rhs = num_expr(parts[0]), parts[1], num_expr(parts[2])
        extra = (lhs.free_symbols | rhs.free_symbols) - {x}
        if extra:
            raise SpecError(f"biểu thức còn biến khác: {', '.join(sorted(map(str, extra)))}")
        dom = sp.calculus.util.continuous_domain(lhs - rhs, x, sp.S.Reals)
        if rel == "=":
            sol = sp.solveset(sp.Eq(lhs, rhs), x, sp.S.Reals)
            if isinstance(sol, sp.ConditionSet):
                raise SpecError("SymPy không giải được chính xác phương trình này")
            sol = sol.intersect(dom) if isinstance(sol, sp.FiniteSet) else sol
        else:
            rels = {"<": sp.Lt, ">": sp.Gt, "<=": sp.Le, ">=": sp.Ge}
            sol = sp.solve_univariate_inequality(rels[rel](lhs, rhs), x, relational=False, domain=sp.S.Reals)
        approxs = [approx(p) for p in sol] if isinstance(sol, sp.FiniteSet) else []
        rel_tex = {"=": "=", "<": "<", ">": ">", "<=": r"\le", ">=": r"\ge"}[rel]
        return {"op": op, "input": f"{sp.latex(lhs)} {rel_tex} {sp.latex(rhs)}",
                "result": f"S = {fmt_set(sol)}", "approx": ", ".join(a for a in approxs if a) or None,
                "domain": fmt_set(dom) if dom != sp.S.Reals else None}
    f = num_expr(text)
    others = f.free_symbols - {x}
    if op == "diff":
        n = int(a.get("order") or 1)
        if not 1 <= n <= 5:
            raise SpecError("cấp đạo hàm từ 1 đến 5")
        d = sp.diff(f, x, n)
        simp = sp.simplify(d)
        fac = sp.factor(simp)
        res = fac if len(str(fac)) < len(str(simp)) else simp
        mark = "'" * n if n <= 3 else f"^{{({n})}}"
        return {"op": op, "input": sp.latex(f), "result": f"y{mark} = {sp.latex(res)}", "approx": None}
    if op == "integrate":
        lo, hi = a.get("a"), a.get("b")
        if lo not in (None, "") and hi not in (None, ""):
            la, lb = num_expr(lo), num_expr(hi)
            v = sp.integrate(f, (x, la, lb))
            if v.has(sp.Integral):
                raise SpecError("SymPy không tính được chính xác tích phân này")
            v = sp.simplify(v)
            return {"op": op, "input": rf"\int_{{{sp.latex(la)}}}^{{{sp.latex(lb)}}} {sp.latex(f)}\,d{var}", "result": sp.latex(v), "approx": approx(v)}
        F = sp.integrate(f, x)
        if F.has(sp.Integral):
            raise SpecError("SymPy không tìm được nguyên hàm sơ cấp")
        return {"op": op, "input": rf"\int {sp.latex(f)}\,d{var}", "result": f"{sp.latex(sp.simplify(F))} + C", "approx": None}
    if op == "limit":
        at = a.get("at", "")
        if at in ("", None):
            raise SpecError("chưa nhập điểm giới hạn")
        p = sp.oo if at in ("oo", "+oo") else -sp.oo if at == "-oo" else num_expr(at)
        side = a.get("side") or "+-"
        if side not in ("+", "-", "+-"):
            raise SpecError("phía giới hạn không hợp lệ")
        if p in (sp.oo, -sp.oo):
            side = "+" if p == -sp.oo else "-"
        v = sp.limit(f, x, p, dir=side)
        pt = "+\\infty" if p == sp.oo else "-\\infty" if p == -sp.oo else sp.latex(p) + ("^+" if side == "+" else "^-" if side == "-" else "")
        res = "+\\infty" if v == sp.oo else "-\\infty" if v == -sp.oo else sp.latex(v)
        if isinstance(v, sp.AccumBounds):
            raise SpecError("giới hạn không tồn tại (dao động)")
        return {"op": op, "input": rf"\lim_{{{var} \to {pt}}} {sp.latex(f)}", "result": res, "approx": approx(v)}
    if op == "simplify":
        mode = a.get("mode") or "simplify"
        fn = {"simplify": sp.simplify, "factor": sp.factor, "expand": sp.expand, "together": sp.together, "apart": lambda e: sp.apart(e, x), "trig": sp.trigsimp}.get(mode)
        if fn is None:
            raise SpecError("kiểu biến đổi không hợp lệ")
        if mode == "apart" and others:
            raise SpecError("tách phân thức chỉ hỗ trợ một biến")
        v = fn(f)
        return {"op": op, "input": sp.latex(f), "result": sp.latex(v), "approx": approx(v)}
    if op == "evaluate":
        if others or f.free_symbols:
            raise SpecError("biểu thức tính giá trị không được chứa biến")
        v = sp.nsimplify(sp.simplify(f)) if f.is_number else f
        return {"op": op, "input": sp.latex(f), "result": sp.latex(sp.simplify(f)), "approx": approx(v)}
    raise SpecError("phép toán không hợp lệ")


def analyze(a):
    t = a.get("task")
    if t == "function":
        return analyze_function(a)
    if t == "sign":
        return analyze_sign(a)
    if t == "toolkit":
        return toolkit(a)
    raise SpecError("task phải là function, sign hoặc toolkit")


class Timeout(Exception):
    pass


def _alarm(*_):
    raise Timeout()


def limit_memory(mb=1024):
    """Chặn biểu thức làm nổ bộ nhớ (ví dụ 10^10^10): vượt giới hạn thì MemoryError, câu đó trả lỗi."""
    try:
        import resource
        resource.setrlimit(resource.RLIMIT_AS, (mb * 1024 * 1024, mb * 1024 * 1024))
    except (ImportError, ValueError, OSError):
        pass


def main():
    limit_memory()
    items = json.load(sys.stdin)
    signal.signal(signal.SIGALRM, _alarm)
    out = []
    for it in items[:500]:
        res = {"id": it.get("id"), "status": "inconclusive", "computed": "", "expected": "", "message": ""}
        spec = str(it.get("spec", ""))[:2000]
        is_analysis = isinstance(it.get("analyze"), dict)
        signal.alarm(15 if is_analysis else 5)
        try:
            if is_analysis:
                a = {k: str(v)[:500] if isinstance(v, str) else v for k, v in it["analyze"].items()}
                res = {"id": it.get("id"), "status": "ok", "result": analyze(a), "message": ""}
            else:
                st, comp, exp, msg = check(spec)
                res.update(status=st, computed=comp[:500], expected=exp[:500], message=msg)
        except Timeout:
            res["status"] = "error" if is_analysis else "inconclusive"
            res["message"] = "quá thời gian"
        except (SpecError, KeyError, ValueError, TypeError, ZeroDivisionError, NotImplementedError) as e:
            if is_analysis:
                res["status"] = "error"
            res["message"] = f"không đọc được đặc tả: {e}"
        except Exception as e:  # SymPy có thể ném nhiều loại lỗi khác
            if is_analysis:
                res["status"] = "error"
            res["message"] = f"lỗi SymPy: {type(e).__name__}"
        finally:
            signal.alarm(0)
        out.append(res)
    json.dump(out, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
