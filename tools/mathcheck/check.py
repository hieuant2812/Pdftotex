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


class Timeout(Exception):
    pass


def _alarm(*_):
    raise Timeout()


def main():
    items = json.load(sys.stdin)
    signal.signal(signal.SIGALRM, _alarm)
    out = []
    for it in items[:500]:
        res = {"id": it.get("id"), "status": "inconclusive", "computed": "", "expected": "", "message": ""}
        spec = str(it.get("spec", ""))[:2000]
        signal.alarm(5)
        try:
            st, comp, exp, msg = check(spec)
            res.update(status=st, computed=comp[:500], expected=exp[:500], message=msg)
        except Timeout:
            res["message"] = "quá thời gian 5 giây"
        except (SpecError, KeyError, ValueError, TypeError, ZeroDivisionError, NotImplementedError) as e:
            res["message"] = f"không đọc được đặc tả: {e}"
        except Exception as e:  # SymPy có thể ném nhiều loại lỗi khác
            res["message"] = f"lỗi SymPy: {type(e).__name__}"
        finally:
            signal.alarm(0)
        out.append(res)
    json.dump(out, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
