import { describe, expect, it } from "vitest";
import { runMathChecks } from "@/server/math/check";

/** Bộ kiểm tra SymPy chạy thật (cần .venv-mathcheck, xem docs/TESTING.md). */
describe("Bộ kiểm tra SymPy (tools/mathcheck/check.py)", () => {
  it("đúng/sai/chưa kết luận cho các loại đặc tả", async () => {
    const cases = {
      nghiem: "loai=nghiem; pt=10^(1-5*x)=1000000; bien=x; dapan=-1",
      nghiemSai: "loai=nghiem; pt=10^(1-5*x)=1000000; bien=x; dapan=1",
      bpt: "loai=bpt; bpt=log(3,81*x)>4; bien=x; dapan=(1;+oo)",
      giatri: "loai=giatri; bt=log(27,9); dapan=2/3",
      bieuthuc: "loai=giatri; bt=log(a^2,a^3); dapan=3/2",
      dongnhat: "loai=dongnhat; vt=log(2,x*y); vp=log(2,x)+log(2,y); duong=x,y; dapan=dung",
      dongnhatSai: "loai=dongnhat; vt=log(2,x+y); vp=log(2,x)+log(2,y); duong=x,y; dapan=dung",
      tap: "loai=tap; bt=[1;5]&(3;7); dapan=(3;5]",
      dem: "loai=demnguyen; bt=[-2;3); dapan=5",
      chen: "loai=giatri; bt=__import__('os').system('id'); dapan=0",
      chen2: "loai=giatri; bt=open(1); dapan=0",
      lạ: "loai=hinhhoc; bt=1; dapan=1",
    };
    const out = await runMathChecks(Object.entries(cases).map(([id, spec]) => ({ id, spec })), { python: process.env.MATHCHECK_PYTHON ?? "./.venv-mathcheck/bin/python" });
    const st = Object.fromEntries(out.map((r) => [r.id, r.status]));
    expect(st).toEqual({
      nghiem: "passed", nghiemSai: "failed", bpt: "passed", giatri: "passed", bieuthuc: "passed", dongnhat: "passed",
      dongnhatSai: "failed", tap: "passed", dem: "passed", chen: "inconclusive", chen2: "inconclusive", lạ: "inconclusive",
    });
  });
  it("không có Python: mọi câu là chưa kiểm được", async () => {
    const out = await runMathChecks([{ id: "a", spec: "loai=giatri; bt=1; dapan=1" }], { python: "/khong/co/python" });
    expect(out[0]).toMatchObject({ status: "inconclusive" });
    expect(out[0].message).toMatch(/MATHCHECK_PYTHON/);
  });
});
