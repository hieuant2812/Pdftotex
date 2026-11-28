import { HttpError } from "../http";
import { LatexError } from "../repos/latex";

/** Đổi lỗi nghiệp vụ LaTeX thành lỗi HTTP có thông báo tiếng Việt. */
export async function latexCall<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof LatexError) throw new HttpError(e.status, e.message, "latex");
    throw e;
  }
}

export async function readTemplateForm(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new HttpError(400, "Dữ liệu tải lên không hợp lệ.", "bad_form");
  }
  const files = await Promise.all(
    form.getAll("files").filter((f): f is File => typeof f === "object" && "arrayBuffer" in f).map(async (f) => ({ name: f.name, data: Buffer.from(await f.arrayBuffer()) })),
  );
  if (files.length > 20) throw new HttpError(422, "Tối đa 20 file mỗi lần.", "too_many_files");
  const field = (k: string) => (form.get(k) === null ? undefined : String(form.get(k)));
  return { files, field };
}
