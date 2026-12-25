/**
 * LaTeX as other programs write math: Word's own equations (OMML), which Google
 * Docs opens too, and MathML, which Word makes an equation of when pasted.
 *
 * Only what is understood completely is converted. For anything else the answer
 * is null, and a picture of the line is used instead: work that is handed in
 * must never quietly lose a piece.
 */

type Node =
  | { is: "text"; text: string; look?: "upright" | "words" }
  | { is: "frac"; top: Node[]; bottom: Node[]; bar: boolean }
  | { is: "root"; of: Node[]; degree: Node[] | null }
  | { is: "script"; base: Node[]; sub: Node[] | null; sup: Node[] | null }
  | { is: "under"; base: Node[]; under: Node[] }
  | { is: "big"; sign: string; sub: Node[] | null; sup: Node[] | null; of: Node[] }
  | { is: "func"; name: Node[]; of: Node[] }
  | { is: "fence"; open: string; close: string; of: Node[] }
  | { is: "accent"; mark: string; of: Node[] }
  | { is: "line"; over: boolean; of: Node[] }
  | { is: "box"; of: Node[] }
  | { is: "table"; rows: Node[][][]; align: "left" | "center" | "eq" };

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

const SYMBOLS: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ϵ", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", vartheta: "ϑ",
  iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", upsilon: "υ",
  phi: "ϕ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π",
  Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  cdot: "⋅", times: "×", div: "÷", pm: "±", mp: "∓", ast: "∗", circ: "∘", bullet: "•", star: "⋆",
  le: "≤", leq: "≤", leqslant: "⩽", ge: "≥", geq: "≥", geqslant: "⩾", ne: "≠", neq: "≠", lt: "<", gt: ">", ll: "≪", gg: "≫",
  approx: "≈", equiv: "≡", cong: "≅", sim: "∼", simeq: "≃", propto: "∝",
  to: "→", rightarrow: "→", leftarrow: "←", leftrightarrow: "↔", Rightarrow: "⇒", Leftarrow: "⇐", Leftrightarrow: "⇔",
  implies: "⟹", iff: "⟺", mapsto: "↦", uparrow: "↑", downarrow: "↓", longrightarrow: "⟶",
  in: "∈", notin: "∉", ni: "∋", subset: "⊂", subseteq: "⊆", supset: "⊃", supseteq: "⊇", cup: "∪", cap: "∩", setminus: "∖",
  emptyset: "∅", varnothing: "∅", forall: "∀", exists: "∃", neg: "¬", lnot: "¬", land: "∧", wedge: "∧", lor: "∨", vee: "∨",
  therefore: "∴", because: "∵", infty: "∞", partial: "∂", nabla: "∇", degree: "°", angle: "∠", measuredangle: "∡",
  perp: "⊥", parallel: "∥", triangle: "△", square: "□", blacksquare: "■", prime: "′", ldots: "…", dots: "…", cdots: "⋯", vdots: "⋮",
  ell: "ℓ", hbar: "ℏ", exponentialE: "e", imaginaryI: "i", differentialD: "d", mid: "∣", vert: "|", lvert: "|", rvert: "|",
  Vert: "‖", lVert: "‖", rVert: "‖", langle: "⟨", rangle: "⟩", lfloor: "⌊", rfloor: "⌋", lceil: "⌈", rceil: "⌉",
  lbrace: "{", rbrace: "}", lbrack: "[", rbrack: "]", lparen: "(", rparen: ")", backslash: "\\", checkmark: "✓",
  "{": "{", "}": "}", "%": "%", $: "$", "#": "#", "&": "&", _: "_", "|": "‖",
};
const SPACES: Record<string, string> = { ",": "\u2009", ":": "\u2005", ";": "\u2005", " ": " ", quad: "\u2003", qquad: "\u2003\u2003", enspace: "\u2002", "!": "" };
const FUNCTIONS = new Set(
  "sin cos tan sec csc cot sinh cosh tanh coth sech csch arcsin arccos arctan arcsec arccsc arccot arsinh arcosh artanh log ln lg exp det gcd lcm deg dim ker arg".split(" "),
);
const LIMITS = new Set(["lim", "max", "min", "sup", "inf"]);
const BIG: Record<string, string> = { sum: "∑", prod: "∏", int: "∫", iint: "∬", iiint: "∭", oint: "∮", bigcup: "⋃", bigcap: "⋂" };
const ACCENTS: Record<string, string> = { vec: "\u20d7", overrightarrow: "\u20d7", hat: "\u0302", widehat: "\u0302", tilde: "\u0303", widetilde: "\u0303", dot: "\u0307", ddot: "\u0308" };
const BLACKBOARD: Record<string, string> = { R: "ℝ", N: "ℕ", Z: "ℤ", Q: "ℚ", C: "ℂ", P: "ℙ" };
const TABLES: Record<string, [string, string]> = {
  matrix: ["", ""], pmatrix: ["(", ")"], bmatrix: ["[", "]"], Bmatrix: ["{", "}"], vmatrix: ["|", "|"], Vmatrix: ["‖", "‖"],
  cases: ["{", ""], array: ["", ""], aligned: ["", ""], align: ["", ""], "align*": ["", ""], split: ["", ""], gathered: ["", ""],
};
/** Only about size and place, which the other program sees to. */
const NOTHING = new Set(["displaystyle", "textstyle", "scriptstyle", "limits", "nolimits", "mathstrut"]);
const RELATIONS = "=<>≤≥⩽⩾≠≈≡→⇒⟹⟺+−,;";

class Unknown extends Error {}

const text = (t: string, look?: "upright" | "words"): Node => ({ is: "text", text: t, ...(look && { look }) });
const isText = (n: Node | undefined, t?: string): n is Extract<Node, { is: "text" }> => n?.is === "text" && !n.look && (t === undefined || n.text === t);

function read(latex: string): Node[] {
  let i = 0;
  const skip = () => {
    while (/\s/.test(latex[i] ?? "")) i++;
  };
  const command = (): string => {
    // On the backslash.
    const name = /^\\([a-zA-Z]+|[^])/.exec(latex.slice(i, i + 40))?.[1];
    if (!name) throw new Unknown("\\");
    i += name.length + 1;
    return name;
  };
  /** What is between braces, as it is written. */
  const raw = (): string => {
    skip();
    if (latex[i] !== "{") throw new Unknown("argument");
    const from = ++i;
    for (let depth = 1; ; i++) {
      if (i >= latex.length) throw new Unknown("}");
      if (latex[i] === "\\") i++;
      else if (latex[i] === "{") depth++;
      else if (latex[i] === "}" && !--depth) return latex.slice(from, i++);
    }
  };
  const argument = (): Node[] => {
    skip();
    if (i >= latex.length || latex[i] === "}") throw new Unknown("argument");
    if (latex[i] === "{") {
      i++;
      const inside = list(() => latex[i] === "}");
      i++;
      return inside;
    }
    return atom();
  };
  const delimiter = (): string => {
    skip();
    if (latex[i] !== "\\") return latex[i++] === "." ? "" : latex[i - 1];
    const name = command();
    if (!SYMBOLS[name]) throw new Unknown(name);
    return SYMBOLS[name];
  };

  /** One thing without its scripts. */
  const atom = (): Node[] => {
    const c = latex[i];
    if (c === "{") return argument();
    if (c !== "\\") {
      i++;
      if (c === "~") return [text(" ")];
      if (c === "&" || c === "}" || c === "$" || c === "#" || c === "%") throw new Unknown(c);
      return [text(c === "-" ? "−" : c === "*" ? "∗" : c)];
    }
    const name = command();
    if (name in SPACES) return SPACES[name] ? [text(SPACES[name])] : [];
    if (NOTHING.has(name)) return [];
    if (SYMBOLS[name]) return [text(SYMBOLS[name])];
    if (FUNCTIONS.has(name) || LIMITS.has(name)) return [text(name, "upright")];
    if (/^[dtc]?frac$/.test(name)) return [{ is: "frac", top: argument(), bottom: argument(), bar: true }];
    if (/^[dt]?binom$/.test(name)) return [{ is: "fence", open: "(", close: ")", of: [{ is: "frac", top: argument(), bottom: argument(), bar: false }] }];
    if (name === "sqrt") {
      skip();
      let degree: Node[] | null = null;
      if (latex[i] === "[") {
        i++;
        degree = list(() => latex[i] === "]");
        i++;
      }
      return [{ is: "root", degree: degree?.length ? degree : null, of: argument() }];
    }
    if (name === "left") {
      const open = delimiter();
      const of = list(() => /^\\right(?![a-zA-Z])/.test(latex.slice(i, i + 7)));
      command();
      return [{ is: "fence", open, close: delimiter(), of }];
    }
    if (/^[bB]igg?[lrm]?$/.test(name)) return [text(delimiter())];
    if (/^(text|textrm|textnormal|mbox)$/.test(name)) {
      const words = raw();
      if (/[\\{}$]/.test(words)) throw new Unknown(words);
      return words ? [text(words, "words")] : [];
    }
    if (/^(mathrm|operatorname|mathup)$/.test(name)) {
      const words = raw();
      if (!/^[\p{L}\d ]*$/u.test(words)) throw new Unknown(words);
      return words ? [text(words, "upright")] : [];
    }
    if (name === "mathbb") {
      const letter = BLACKBOARD[raw()];
      if (!letter) throw new Unknown(name);
      return [text(letter)];
    }
    if (ACCENTS[name]) return [{ is: "accent", mark: ACCENTS[name], of: argument() }];
    if (name === "overline" || name === "bar" || name === "underline") return [{ is: "line", over: name !== "underline", of: argument() }];
    if (name === "boxed" || name === "fbox") return [{ is: "box", of: argument() }];
    if (name === "placeholder") {
      raw();
      return [];
    }
    if (name === "begin") return [table()];
    throw new Unknown(name);
  };

  const table = (): Node => {
    const name = raw();
    if (!TABLES[name]) throw new Unknown(name);
    if (name === "array") raw();
    const rows: Node[][][] = [[]];
    for (;;) {
      rows[rows.length - 1].push(list(() => latex[i] === "&" || /^\\(\\|end(?![a-zA-Z]))/.test(latex.slice(i, i + 5))));
      if (latex[i] === "&") i++;
      else if (command() === "\\") rows.push([]);
      else break;
    }
    if (raw() !== name) throw new Unknown("end");
    if (rows.length > 1 && rows[rows.length - 1].every((cell) => !cell.length)) rows.pop();
    const [open, close] = TABLES[name];
    const align = name === "cases" ? "left" : /^(align|split)/.test(name) ? "eq" : "center";
    const cells: Node = { is: "table", rows, align };
    return open || close ? { is: "fence", open, close, of: [cells] } : cells;
  };

  const list = (ends: () => boolean): Node[] => {
    const out: Node[] = [];
    for (;;) {
      skip();
      if (ends()) return out;
      if (i >= latex.length) throw new Unknown("end");
      let base = /[\^_']/.test(latex[i]) ? null : atom();
      let sub: Node[] | null = null;
      let sup: Node[] | null = null;
      for (skip(); i < latex.length && /[\^_']/.test(latex[i]) && !ends(); skip()) {
        const mark = latex[i++];
        if (mark === "'") sup = [...(sup ?? []), text("′")];
        else if (mark === "_") {
          if (sub) throw new Unknown("__");
          sub = argument();
        } else sup = [...(sup ?? []), ...argument()];
      }
      // Scripts on nothing belong to what is before them.
      if (!base?.length && (sub || sup)) {
        const last = out.pop();
        base = last ? [last] : [text("\u200b")];
      }
      if (base && sup?.length === 1 && isText(sup[0]) && "∘°".includes(sup[0].text)) {
        base = [...base, text("°")];
        sup = null;
      }
      if (sub?.length === 0) sub = null;
      if (sup?.length === 0) sup = null;
      const name = base?.length === 1 && base[0].is === "text" ? base[0].text : "";
      if (!base) continue;
      if (!sub && !sup) out.push(...base);
      else if (LIMITS.has(name) && sub && !sup) out.push({ is: "under", base, under: sub });
      else out.push({ is: "script", base, sub, sup });
    }
  };

  return gather(list(() => i >= latex.length));
}

const nameOf = (n: Node): string | null =>
  n.is === "text" && n.look === "upright" ? n.text : (n.is === "script" || n.is === "under") && n.base.length === 1 ? nameOf(n.base[0]) : null;
const signOf = (n: Node): string | null =>
  isText(n) && Object.values(BIG).includes(n.text) ? n.text : n.is === "script" && n.base.length === 1 ? signOf(n.base[0]) : null;

/** Gives functions what they are of, and big signs what they are over. It looks
 *  the same, but Word leaves a hole where one has nothing. */
function gather(nodes: Node[]): Node[] {
  const out: Node[] = [];
  const all = nodes.map(inside);
  for (let i = 0; i < all.length; i++) {
    const n = all[i];
    const name = nameOf(n);
    const sign = signOf(n);
    const rest = all.slice(i + 1);
    const blank = rest.findIndex((r) => !(isText(r) && !r.text.trim()));
    const next = rest[blank];
    if (name && (FUNCTIONS.has(name) || LIMITS.has(name)) && next && !(isText(next) && (RELATIONS + ")]|}⋅×").includes(next.text)) && !(next.is === "text" && next.look === "words")) {
      // sin 2x is of 2x; sin(x)y is only of (x).
      let end = blank + 1;
      if (isText(next) && next.text !== "(") while (isText(rest[end]) && /^[\p{L}\d.°]$/u.test((rest[end] as { text: string }).text)) end++;
      else if (isText(next)) end = closing(rest, blank);
      if (nameOf(next)) end = rest.length === blank + 1 ? end : blank + 1 + takes(rest.slice(blank + 1));
      out.push({ is: "func", name: [n], of: gather(rest.slice(blank, end)) });
      i += end;
    } else if (sign) {
      const stop = rest.findIndex((r) => isText(r) && RELATIONS.includes(r.text) && r.text !== "," && r.text !== "+" && r.text !== "−");
      const end = stop < 0 ? rest.length : stop;
      const [sub, sup] = n.is === "script" ? [n.sub, n.sup] : [null, null];
      if (!end) out.push(n);
      else out.push({ is: "big", sign, sub, sup, of: gather(rest.slice(0, end)) });
      i += end;
    } else out.push(n);
  }
  return out;
}

/** How much a function in a function takes: ln sin x. */
const takes = (rest: Node[]): number => {
  const first = rest.findIndex((r) => !(isText(r) && !r.text.trim()));
  if (first < 0 || (isText(rest[first]) && (RELATIONS + ")]").includes((rest[first] as { text: string }).text))) return 0;
  return isText(rest[first], "(") ? closing(rest, first) : first + 1;
};

/** Just past the bracket that closes the one at `from`. */
function closing(nodes: Node[], from: number): number {
  let depth = 0;
  for (let i = from; i < nodes.length; i++) {
    if (isText(nodes[i], "(")) depth++;
    else if (isText(nodes[i], ")") && !--depth) return i + 1;
    // A script on a bracket: (x)^2.
    else if (nodes[i].is === "script" && isText((nodes[i] as { base: Node[] }).base[0], ")") && !--depth) return i + 1;
  }
  return nodes.length;
}

function inside(n: Node): Node {
  switch (n.is) {
    case "text":
      return n;
    case "frac":
      return { ...n, top: gather(n.top), bottom: gather(n.bottom) };
    case "root":
      return { ...n, of: gather(n.of), degree: n.degree && gather(n.degree) };
    case "script":
      return { ...n, base: n.base.map(inside), sub: n.sub && gather(n.sub), sup: n.sup && gather(n.sup) };
    case "under":
      return { ...n, under: gather(n.under) };
    case "table":
      return { ...n, rows: n.rows.map((r) => r.map(gather)) };
    default:
      return { ...n, of: gather(n.of) };
  }
}

/** The math in LaTeX, or null if something in it isn't known here. */
function parse(latex: string): Node[] | null {
  try {
    return read(latex.replace(/\\(i{0,2}int|oint|sum|prod|bigcup|bigcap)(?![a-zA-Z])/g, (_, name: string) => `${BIG[name]} `));
  } catch (e) {
    if (e instanceof Unknown) return null;
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

export const escapeXml = (s: string): string =>
  s
    // Characters that XML can't have at all.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Neighbouring characters that look alike, as one. */
function joined(nodes: Node[]): Node[] {
  const out: Node[] = [];
  for (const n of nodes) {
    const last = out[out.length - 1];
    if (isText(n) && isText(last)) out[out.length - 1] = text(last.text + n.text);
    else out.push(n);
  }
  return out;
}

const FONT = '<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr>';
const val = (tag: string, v: string) => `<m:${tag} m:val="${escapeXml(v)}"/>`;

function omml(nodes: Node[]): string {
  return joined(nodes).map(ommlOf).join("");
}
const slot = (tag: string, nodes: Node[]) => `<m:${tag}>${omml(nodes)}</m:${tag}>`;

function ommlOf(n: Node): string {
  switch (n.is) {
    case "text": {
      const look = n.look === "words" ? "<m:rPr><m:nor/></m:rPr>" : n.look ? `<m:rPr>${val("sty", "p")}</m:rPr>` : "";
      return `<m:r>${look}${FONT}<m:t xml:space="preserve">${escapeXml(n.text)}</m:t></m:r>`;
    }
    case "frac":
      return `<m:f>${n.bar ? "" : `<m:fPr>${val("type", "noBar")}</m:fPr>`}${slot("num", n.top)}${slot("den", n.bottom)}</m:f>`;
    case "root":
      return `<m:rad>${n.degree ? "" : `<m:radPr>${val("degHide", "1")}</m:radPr>`}${slot("deg", n.degree ?? [])}${slot("e", n.of)}</m:rad>`;
    case "script": {
      const tag = n.sub && n.sup ? "sSubSup" : n.sub ? "sSub" : "sSup";
      return `<m:${tag}>${slot("e", n.base)}${n.sub ? slot("sub", n.sub) : ""}${n.sup ? slot("sup", n.sup) : ""}</m:${tag}>`;
    }
    case "under":
      return `<m:limLow>${slot("e", n.base)}${slot("lim", n.under)}</m:limLow>`;
    case "big": {
      const place = /[∫∬∭∮]/.test(n.sign) ? "subSup" : "undOvr";
      const hide = (n.sub ? "" : val("subHide", "1")) + (n.sup ? "" : val("supHide", "1"));
      return `<m:nary><m:naryPr>${val("chr", n.sign)}${val("limLoc", place)}${hide}</m:naryPr>${slot("sub", n.sub ?? [])}${slot("sup", n.sup ?? [])}${slot("e", n.of)}</m:nary>`;
    }
    case "func":
      return `<m:func>${slot("fName", n.name)}${slot("e", n.of)}</m:func>`;
    case "fence":
      return `<m:d><m:dPr>${val("begChr", n.open)}${val("endChr", n.close)}</m:dPr>${slot("e", n.of)}</m:d>`;
    case "accent":
      return `<m:acc><m:accPr>${val("chr", n.mark)}</m:accPr>${slot("e", n.of)}</m:acc>`;
    case "line":
      return `<m:bar><m:barPr>${val("pos", n.over ? "top" : "bot")}</m:barPr>${slot("e", n.of)}</m:bar>`;
    case "box":
      return `<m:borderBox>${slot("e", n.of)}</m:borderBox>`;
    case "table": {
      const wide = Math.max(...n.rows.map((r) => r.length));
      const columns = Array.from({ length: wide }, (_, i) => {
        const side = n.align === "eq" ? (i % 2 ? "left" : "right") : n.align;
        return `<m:mc><m:mcPr>${val("count", "1")}${val("mcJc", side)}</m:mcPr></m:mc>`;
      }).join("");
      const rows = n.rows.map((r) => `<m:mr>${Array.from({ length: wide }, (_, i) => slot("e", r[i] ?? [])).join("")}</m:mr>`).join("");
      return `<m:m><m:mPr>${val("plcHide", "1")}<m:mcs>${columns}</m:mcs></m:mPr>${rows}</m:m>`;
    }
  }
}

const mrow = (nodes: Node[]) => `<mrow>${joined(nodes).map(mathMlOf).join("")}</mrow>`;

function mathMlOf(n: Node): string {
  switch (n.is) {
    case "text":
      if (n.look === "words") return `<mtext>${escapeXml(n.text.replace(/ /g, "\u00a0"))}</mtext>`;
      if (n.look) return `<mi mathvariant="normal">${escapeXml(n.text)}</mi>`;
      return n.text.replace(/[\d.]*\d|[\p{L}°∞∅′]|[^]/gu, (t) => {
        const tag = /\d/.test(t) ? "mn" : /[\p{L}∞∅]/u.test(t) ? "mi" : !t.trim() ? "mtext" : "mo";
        return `<${tag}>${escapeXml(t.replace(/^ $/, "\u00a0"))}</${tag}>`;
      });
    case "frac":
      return `<mfrac${n.bar ? "" : ' linethickness="0"'}>${mrow(n.top)}${mrow(n.bottom)}</mfrac>`;
    case "root":
      return n.degree ? `<mroot>${mrow(n.of)}${mrow(n.degree)}</mroot>` : `<msqrt>${mrow(n.of)}</msqrt>`;
    case "script": {
      const tag = n.sub && n.sup ? "msubsup" : n.sub ? "msub" : "msup";
      return `<${tag}>${mrow(n.base)}${n.sub ? mrow(n.sub) : ""}${n.sup ? mrow(n.sup) : ""}</${tag}>`;
    }
    case "under":
      return `<munder>${mrow(n.base)}${mrow(n.under)}</munder>`;
    case "big": {
      const around = /[∫∬∭∮]/.test(n.sign) ? ["msubsup", "msub", "msup"] : ["munderover", "munder", "mover"];
      const tag = n.sub && n.sup ? around[0] : n.sub ? around[1] : n.sup ? around[2] : "mrow";
      return `<${tag}><mo>${n.sign}</mo>${n.sub ? mrow(n.sub) : ""}${n.sup ? mrow(n.sup) : ""}</${tag}>${mrow(n.of)}`;
    }
    case "func":
      return `${mrow(n.name)}<mo>&#x2061;</mo>${mrow(n.of)}`;
    case "fence":
      return `<mrow><mo fence="true">${escapeXml(n.open)}</mo>${mrow(n.of)}<mo fence="true">${escapeXml(n.close)}</mo></mrow>`;
    case "accent":
      return `<mover accent="true">${mrow(n.of)}<mo>${({ "\u20d7": "→", "\u0302": "^", "\u0303": "~", "\u0307": "˙", "\u0308": "¨" })[n.mark]}</mo></mover>`;
    case "line":
      return n.over ? `<mover accent="true">${mrow(n.of)}<mo>¯</mo></mover>` : `<munder>${mrow(n.of)}<mo>_</mo></munder>`;
    case "box":
      return `<menclose notation="box">${mrow(n.of)}</menclose>`;
    case "table":
      return `<mtable${n.align === "left" ? ' columnalign="left"' : n.align === "eq" ? ' columnalign="right left"' : ""}>${n.rows.map((r) => `<mtr>${r.map((c) => `<mtd>${mrow(c)}</mtd>`).join("")}</mtr>`).join("")}</mtable>`;
  }
}

/** A Word equation, or null. */
export function toOmml(latex: string): string | null {
  const nodes = parse(latex);
  return nodes && `<m:oMath>${omml(nodes)}</m:oMath>`;
}

export function toMathMl(latex: string): string | null {
  const nodes = parse(latex);
  return nodes && `<math xmlns="http://www.w3.org/1998/Math/MathML">${mrow(nodes)}</math>`;
}
