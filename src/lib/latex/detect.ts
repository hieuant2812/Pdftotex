/** Nhận diện nội dung mẫu LaTeX (preamble, .sty, .cls) do giáo viên tải lên. */
export interface DetectedTemplate {
  documentClass: string | null;
  packages: string[];
  commands: string[];
  environments: string[];
  tikzStyles: string[];
  /** Kiểu câu hỏi mà mẫu hỗ trợ. */
  questionStyle: "trondethi" | "ex_test" | "none";
  providesPackage: string | null;
}

const uniq = (a: string[]) => [...new Set(a)].sort();

export function detectTemplate(...sources: string[]): DetectedTemplate {
  const src = sources.join("\n").replace(/(^|[^\\])%.*$/gm, "$1");
  const packages = [...src.matchAll(/\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g)].flatMap((m) => m[1].split(",").map((s) => s.trim()).filter(Boolean));
  const commands = [
    ...[...src.matchAll(/\\(?:newcommand|renewcommand|providecommand|DeclareRobustCommand)\*?\s*\{?\\([A-Za-z@]+)/g)].map((m) => m[1]),
    ...[...src.matchAll(/\\(?:NewDocumentCommand|RenewDocumentCommand|DeclareDocumentCommand|ProvideDocumentCommand)\s*\{?\s*\\([A-Za-z@]+)/g)].map((m) => m[1]),
    ...[...src.matchAll(/\\(?:g|e|x)?def\s*\\([A-Za-z]+)/g)].map((m) => m[1]),
  ].filter((c) => !c.includes("@"));
  const environments = [...src.matchAll(/\\(?:newenvironment|renewenvironment|NewDocumentEnvironment|newtheorem)\*?\s*\{([^}]+)\}/g)].map((m) => m[1]);
  const tikzStyles = [...src.matchAll(/([A-Za-z][\w ]*?)\s*\/\.style/g)].map((m) => m[1].trim());
  const cls = /\\documentclass\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/.exec(src)?.[1] ?? null;
  const prov = /\\Provides(?:Expl)?(?:Package|Class)\s*\{([^}]*)\}/.exec(src)?.[1] ?? null;
  const cmdSet = new Set(commands);
  const questionStyle = ["cauTN", "cauDS", "cauTLN"].every((c) => cmdSet.has(c))
    ? "trondethi"
    : packages.includes("ex_test") || environments.includes("ex")
      ? "ex_test"
      : "none";
  return { documentClass: cls, packages: uniq(packages), commands: uniq(commands), environments: uniq(environments), tikzStyles: uniq(tikzStyles), questionStyle, providesPackage: prov };
}
