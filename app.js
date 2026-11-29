const byId = (id) => document.getElementById(id);
const sides = ["before", "after"];
const labels = { added: "Eklendi", removed: "Silindi", changed: "Değişti" };
const sample = [
  {
    title: "Yeldeğirmeni Vadisi",
    enabled: true,
    options: { zoom: 1, theme: "light" },
    tags: ["köy", "üs"],
    retired: true,
  },
  {
    title: "Yeldeğirmeni Vadisi",
    enabled: true,
    options: { zoom: 1.5, theme: "dark" },
    tags: ["köy", "portal"],
    sharing: "read-only",
  },
];
const inputLimit = 1024 * 1024;
const reportLimit = 1000;
let active = "all";
let report = null;

function kind(value) {
  if (Array.isArray(value)) return "array";
  return value !== null && typeof value === "object" ? "object" : "value";
}

function pointer(key) {
  return String(key).replaceAll("~", "~0").replaceAll("/", "~1");
}

function checkDepth(value) {
  const pending = [{ value, depth: 0 }];
  while (pending.length) {
    const current = pending.pop();
    if (current.depth > 200)
      throw Error("Belge 200 iç içe katman sınırını aşıyor.");
    if (kind(current.value) === "value") continue;
    for (const child of Object.values(current.value))
      pending.push({ value: child, depth: current.depth + 1 });
  }
}

function calculate(before, after) {
  const records = [];
  const queue = [{ before, after, path: "" }];
  while (queue.length && records.length < reportLimit) {
    const item = queue.pop();
    const { before: a, after: b, path } = item;
    if (item.type) {
      records.push(item);
      continue;
    }
    if (a === b) continue;
    const left = kind(a);
    const right = kind(b);
    if (left !== right || left === "value") {
      records.push({ type: "changed", path, before: a, after: b });
      continue;
    }
    const keys =
      left === "array"
        ? Array.from({ length: Math.max(a.length, b.length) }, (_, i) => i)
        : [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
    for (const key of keys.reverse()) {
      const next = path + "/" + pointer(key);
      if (!Object.hasOwn(a, key))
        queue.push({ type: "added", path: next, after: b[key] });
      else if (!Object.hasOwn(b, key))
        queue.push({ type: "removed", path: next, before: a[key] });
      else queue.push({ before: a[key], after: b[key], path: next });
    }
  }
  return { records, limited: queue.length > 0 };
}

function node(tag, text, cls) {
  const item = document.createElement(tag);
  item.textContent = text;
  if (cls) item.className = cls;
  return item;
}

function render() {
  const entries = byId("entries");
  entries.replaceChildren();
  byId("download").disabled = !report?.records.length;
  if (!report) {
    byId("status").textContent = "Belgeler hazır olduğunda karşılaştır.";
    return;
  }
  byId("status").textContent = report.limited
    ? `İlk ${reportLimit} fark gösteriliyor.`
    : report.records.length
      ? `${report.records.length} alan farklı.`
      : "İki belge aynı.";
  const filtered = report.records.filter(
    (entry) => active === "all" || entry.type === active,
  );
  if (!filtered.length && report.records.length)
    entries.append(node("p", "Bu türde fark yok.", "empty"));
  for (const entry of filtered) {
    const card = node("article", "", "entry");
    const heading = node("div", "", "entry-head");
    heading.append(
      node("span", labels[entry.type], "tag " + entry.type),
      node("code", entry.path || "(kök)"),
    );
    const values = node("div", "", "change-values");
    for (const [side, label] of [
      ["before", "Önce"],
      ["after", "Sonra"],
    ]) {
      if (!Object.hasOwn(entry, side)) continue;
      const value = node("div", "");
      value.append(
        node("span", label),
        node("pre", JSON.stringify(entry[side], null, 2)),
      );
      values.append(value);
    }
    card.append(heading, values);
    entries.append(card);
  }
}

function compare() {
  const parsed = [];
  for (const side of sides) {
    const input = byId(side);
    const error = byId("error-" + side);
    error.textContent = "";
    input.removeAttribute("aria-invalid");
    try {
      if (!input.value.trim()) throw Error("Bir JSON belgesi gir.");
      if (new TextEncoder().encode(input.value).length > inputLimit)
        throw Error("Belge 1 MB sınırını aşıyor.");
      const value = JSON.parse(input.value);
      checkDepth(value);
      parsed.push(value);
    } catch (issue) {
      input.setAttribute("aria-invalid", "true");
      error.textContent =
        issue instanceof SyntaxError
          ? "Geçersiz JSON. " + issue.message
          : issue.message;
    }
  }
  report = parsed.length === 2 ? calculate(...parsed) : null;
  render();
}

for (const side of sides) {
  byId(side).addEventListener("input", () => {
    report = null;
    byId("error-" + side).textContent = "";
    byId(side).removeAttribute("aria-invalid");
    render();
  });
  byId("file-" + side).addEventListener("change", async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    if (file.size > inputLimit) {
      byId("error-" + side).textContent = "1 MB altında bir JSON dosyası seç.";
      event.target.value = "";
      return;
    }
    try {
      byId(side).value = await file.text();
      compare();
    } catch {
      byId("error-" + side).textContent = "Dosya okunamadı.";
    }
    event.target.value = "";
  });
}
byId("compare").onclick = compare;
byId("swap").onclick = () => {
  [byId("before").value, byId("after").value] = [
    byId("after").value,
    byId("before").value,
  ];
  compare();
};
byId("sample").onclick = () => {
  sides.forEach((side, index) => {
    byId(side).value = JSON.stringify(sample[index], null, 2);
  });
  compare();
};
for (const filter of document.querySelectorAll("[data-filter]")) {
  filter.onclick = () => {
    active = filter.dataset.filter;
    document
      .querySelectorAll("[data-filter]")
      .forEach((button) =>
        button.setAttribute("aria-pressed", String(button === filter)),
      );
    render();
  };
}
byId("download").onclick = () => {
  if (!report) return;
  const file = new Blob([JSON.stringify(report, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = "json-farklari.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
byId("sample").click();
