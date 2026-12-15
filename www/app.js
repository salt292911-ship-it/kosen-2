let initialData = [];
let data = [];
let mode = "producer";
const $ = id => document.getElementById(id);
const norm = v => String(v ?? "").normalize("NFKC").trim().toLowerCase();

function start() {
  initialData = Array.isArray(window.INITIAL_DATA) ? window.INITIAL_DATA : [];
  try {
    const saved = localStorage.getItem("shippingData");
    data = saved ? JSON.parse(saved) : initialData;
  } catch (error) {
    data = initialData;
  }
  if (!Array.isArray(data)) data = initialData;
  updateInfo();
  fillOptions();
  render();
}

function updateInfo() {
  $("dataInfo").textContent = `登録データ：${data.length}件`;
}

function uniqueValues(key) {
  return [...new Set(data.map(row => String(row[key] ?? "").trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "ja", { numeric: true }));
}

function fillOptions() {
  const select = $("searchSelect");
  const key = mode === "producer" ? "producer" : "variety";
  const values = uniqueValues(key);
  select.innerHTML = '<option value="">選択してください</option>' +
    values.map(value => `<option value="${esc(value)}">${esc(value)}</option>`).join("");
}

document.querySelectorAll(".tab").forEach(button => {
  button.addEventListener("click", () => {
    mode = button.dataset.mode;
    document.querySelectorAll(".tab").forEach(tab => tab.classList.toggle("active", tab === button));
    $("searchLabel").textContent = mode === "producer" ? "生産者Noを選択" : "品種名を選択";
    $("hint").textContent = mode === "producer"
      ? "生産者Noを選ぶと自動で検索します"
      : "品種名を選ぶと自動で検索します";
    fillOptions();
    render();
  });
});

$("searchSelect").addEventListener("change", render);

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
}

function render() {
  const selected = $("searchSelect").value;
  const key = mode === "producer" ? "producer" : "variety";
  const filtered = selected ? data.filter(row => String(row[key] ?? "") === selected) : [];
  $("resultCount").textContent = `${filtered.length}件`;
  const total = filtered.reduce((sum, row) => sum + (Number(String(row.quantity).replace(/,/g, "")) || 0), 0);
  $("stats").textContent = selected
    ? `該当 ${filtered.length}件　／　数量合計 ${total.toLocaleString("ja-JP")}`
    : `登録データ ${data.length}件　／　項目を選択してください`;
  $("results").innerHTML = filtered.map(row => `<tr>
    <td>${esc(row.producer)}</td>
    <td>${esc(row.variety)}</td>
    <td>${esc(row.destination)}</td>
    <td>${esc(row.package)}</td>
    <td>${esc(row.spec)}</td>
    <td class="quantity">${esc(row.quantity)}</td>
  </tr>`).join("");
  $("empty").hidden = filtered.length !== 0 || !selected;
}

async function readCsvText(file) {
  const buf = await file.arrayBuffer();
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); }
  catch (error) { return new TextDecoder("shift_jis").decode(buf); }
}

function parseCSV(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const char = text[i], next = text[i + 1];
    if (char === '"' && quoted && next === '"') { field += '"'; i++; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { row.push(field); field = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") i++;
      row.push(field);
      if (row.some(value => value.trim())) rows.push(row);
      row = []; field = "";
    } else field += char;
  }
  row.push(field);
  if (row.some(value => value.trim())) rows.push(row);
  return rows;
}

$("csvFile").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const rows = parseCSV(await readCsvText(file));
    if (!rows.length) throw new Error("CSVにデータがありません。");
    const header = rows.shift().map(value => value.trim().replace(/^\uFEFF/, ""));
    const columns = [
      ["生産者No", "producer"], ["出荷先", "destination"], ["品種", "variety"],
      ["荷姿", "package"], ["規格", "spec"], ["数量", "quantity"]
    ];
    const indexes = columns.map(([label]) => header.indexOf(label));
    if (indexes.some(index => index < 0)) {
      throw new Error("見出しに「生産者No・出荷先・品種・荷姿・規格・数量」の6列が必要です。");
    }
    const next = rows.map(row => Object.fromEntries(columns.map(([, key], i) => [key, row[indexes[i]] ?? ""])))
      .filter(row => Object.values(row).some(value => String(value).trim()));
    if (!next.length) throw new Error("データ行が見つかりません。");
    data = next;
    localStorage.setItem("shippingData", JSON.stringify(data));
    updateInfo(); fillOptions(); render();
    $("importMessage").textContent = `${data.length}件を取り込み、この端末に保存しました。`;
  } catch (error) {
    $("importMessage").textContent = `読み込みできません：${error.message}`;
  }
  event.target.value = "";
});

$("restore").addEventListener("click", () => {
  if (confirm("最初に登録されていたデータに戻しますか？")) {
    data = initialData;
    localStorage.removeItem("shippingData");
    updateInfo(); fillOptions(); render();
    $("importMessage").textContent = "初期データに戻しました。";
  }
});

$("export").addEventListener("click", async () => {
  const header = ["生産者No", "出荷先", "品種", "荷姿", "規格", "数量"];
  const rows = [header, ...data.map(row => [row.producer, row.destination, row.variety, row.package, row.spec, row.quantity])];
  const csv = "\uFEFF" + rows.map(row => row.map(value => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const cap = window.Capacitor;
  if (cap && cap.isNativePlatform && cap.isNativePlatform()) {
    try {
      const { Filesystem, Share } = cap.Plugins;
      const file = await Filesystem.writeFile({ path: "shipping-data.csv", data: csv, directory: "CACHE", encoding: "utf8" });
      await Share.share({ title: "出荷データ", url: file.uri });
    } catch (error) {
      $("importMessage").textContent = `出力できません：${error.message || error}`;
    }
    return;
  }
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = "出荷データ.csv"; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

start();
